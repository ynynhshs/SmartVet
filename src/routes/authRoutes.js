const express = require('express');
const rateLimit = require('express-rate-limit');
const { body, validationResult } = require('express-validator');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const path = require('path');

const User = require('../models/User');
const VeterinaryUser = require('../models/VeterinaryUser');
const ClinicSettings = require('../models/ClinicSettings');
const {
    hashPassword,
    comparePassword,
    hashPin,
    comparePin,
    isValidPin,
    PIN_MIN_LENGTH,
    createAccessToken
} = require('../services/authService');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

// Configure Cloudinary for Registration Profile Photos
cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
});

const registerPhotoStorage = new CloudinaryStorage({
    cloudinary: cloudinary,
    params: {
        folder: 'smartvet/profiles',
        allowed_formats: ['jpg', 'png', 'webp']
    }
});

const registerPhotoUpload = multer({
    storage: registerPhotoStorage,
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, callback) => {
        const allowed = ['image/jpeg', 'image/png', 'image/webp'];
        if (!allowed.includes(file.mimetype)) {
            return callback(new Error('Profile photo must be a JPG, PNG, or WebP image.'));
        }
        callback(null, true);
    }
});

// Turns multer failures (wrong file type, oversized photo) into a readable 400
// instead of letting them fall through to the 500 handler.
/**
 * Wrap the profile-photo multer upload so file-type and size failures return a
 * readable 400 JSON response instead of falling through to the 500 handler.
 */
function handleRegisterPhoto(req, res, next) {
    registerPhotoUpload.single('profilePhoto')(req, res, (error) => {
        if (!error) {
            return next();
        }

        if (error.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
                success: false,
                message: 'Profile photo must be 5 MB or smaller.'
            });
        }

        return res.status(400).json({
            success: false,
            message: error.message || 'Unable to upload the profile photo.'
        });
    });
}

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    // Clinic System Settings: max password attempts per 15 minutes (default 10).
    limit: async () => {
        try {
            const settings = await ClinicSettings.getSettings();
            const n = Number(settings.maxLoginAttempts);
            return Number.isFinite(n) && n >= 1 ? n : 10;
        } catch (e) {
            return 10;
        }
    },
    standardHeaders: true, legacyHeaders: false,
    message: { success: false, message: 'Too many login attempts. Please try again later.' }
});

const registerLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false,
    message: { success: false, message: 'Too many registration attempts. Please try again later.' }
});

// PIN sign-in and PIN reset are intentionally stricter than the password
// login limiter: a PIN has far fewer possible values than a password.
const pinLoginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
    message: { success: false, message: 'Too many PIN attempts. Please try again later.' }
});

const pinResetLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false,
    message: { success: false, message: 'Too many PIN reset attempts. Please try again later.' }
});

// POST /api/auth/veterinary/login
// Veterinary staff sign-in. The owner collection is never consulted here, so
// an owner account cannot open the clinic workspace.
/**
 * Veterinary staff sign-in. Looks up only the VeterinaryUser collection, so an
 * owner account cannot open the clinic workspace, and always returns one generic
 * 401 message to avoid account enumeration. Returns a Bearer token.
 */
router.post(
    '/veterinary/login',
    loginLimiter,
    [
        body('email').isString().trim().isEmail(),
        body('password').isString().notEmpty().custom((p) => Buffer.byteLength(p, 'utf8') <= 72)
    ],
    async (req, res, next) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({ success: false, message: 'Please provide a valid email and password.' });
        }

        const email = req.body.email.trim().toLowerCase();
        const password = req.body.password;

        try {
            const account = await VeterinaryUser.findByEmailWithPassword(email);

            // One generic message so the endpoint cannot be used to discover
            // which staff accounts exist or are disabled.
            const passwordIsValid = account && account.status === 'active'
                ? await comparePassword(password, account.passwordHash)
                : false;

            if (!account || !passwordIsValid) {
                return res.status(401).json({ success: false, message: 'Invalid email or password.' });
            }

            const accessToken = createAccessToken({ _id: account._id });
            account.lastLoginAt = new Date();
            await account.save();

            return res.status(200).json({
                success: true,
                message: 'Login successful.',
                tokenType: 'Bearer',
                accessToken,
                expiresIn: process.env.JWT_EXPIRES_IN || '1h',
                user: {
                    id: account._id.toString(),
                    fullName: account.fullName,
                    email: account.email,
                    role: account.role,
                    status: account.status,
                    mustChangePassword: Boolean(account.mustChangePassword),
                    hasPin: false
                }
            });
        } catch (error) {
            return next(error);
        }
    }
);

// POST /api/auth/register
/**
 * Register a pet owner. Enforces a unique email across both the owner and
 * veterinary collections, stores an optional Cloudinary profile photo, and
 * returns a Bearer token plus the created account.
 */
router.post(
    '/register',
    registerLimiter,
    handleRegisterPhoto, // Handle file upload
    [
        body('fullName').isString().trim().isLength({ min: 2, max: 120 })
            .withMessage('Please enter your full name (2–120 characters).'),
        body('email').isString().trim().isEmail().withMessage('Please enter a valid email address.').isLength({ max: 254 }),
        body('password').isString().isLength({ min: 8 }).withMessage('Password must be at least 8 characters.')
            .custom((p) => Buffer.byteLength(p, 'utf8') <= 72)
            .withMessage('Password must be 72 bytes or fewer.'),
        body('phone').optional({ checkFalsy: true }).isString().trim().isLength({ max: 30 })
            .withMessage('Mobile number must be 30 characters or fewer.'),
        body('dateOfBirth').optional({ checkFalsy: true }).isISO8601().withMessage('Please enter a valid date of birth.').toDate(),
        body('gender').optional({ checkFalsy: true }).isString(),
        body('civilStatus').optional({ checkFalsy: true }).isString(),
        body('nationality').optional({ checkFalsy: true }).isString().trim().isLength({ max: 100 })
            .withMessage('Nationality must be 100 characters or fewer.'),
        body('govId').optional({ checkFalsy: true }).isString().trim().isLength({ max: 100 })
            .withMessage('Government ID must be 100 characters or fewer.'),
        body('occupation').optional({ checkFalsy: true }).isString(),
        body('address').optional({ checkFalsy: true }).isString().trim().isLength({ max: 250 })
            .withMessage('Address must be 250 characters or fewer.'),
        body('permanentAddress').optional({ checkFalsy: true }).isString().trim().isLength({ max: 250 })
            .withMessage('Permanent address must be 250 characters or fewer.')
    ],
    async (req, res, next) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({ success: false, message: errors.array()[0].msg });
        }

        const email = req.body.email.trim().toLowerCase();

        try {
            // Clinic System Settings: can disable new pet owner self-registration.
            const clinicSettings = await ClinicSettings.getSettings();
            if (clinicSettings.allowOwnerRegistration === false) {
                return res.status(403).json({
                    success: false,
                    message: 'New pet owner registration is currently disabled.'
                });
            }

            // Emails are unique across both sign-in collections, so an owner
            // cannot register an address that belongs to a staff account.
            const [existingUser, existingStaff] = await Promise.all([
                User.findOne({ email }).lean(),
                VeterinaryUser.findOne({ email }).select('_id').lean()
            ]);

            if (existingUser || existingStaff) {
                return res.status(409).json({ success: false, message: 'An account with this email already exists.' });
            }

            const passwordHash = await hashPassword(req.body.password);

            const userData = {
                fullName: req.body.fullName.trim(),
                email: email,
                passwordHash,
                role: 'owner',
                status: 'active',
                phone: req.body.phone || '',
                dateOfBirth: req.body.dateOfBirth || null,
                gender: req.body.gender || '',
                civilStatus: req.body.civilStatus || '',
                nationality: req.body.nationality || '',
                govId: req.body.govId || '',
                occupation: req.body.occupation || '',
                address: req.body.address || '',
                permanentAddress: req.body.permanentAddress || ''
            };

            // Attach photo data if uploaded
            if (req.file) {
                userData.profilePhotoFilename = req.file.path; 
                userData.profilePhotoContentType = req.file.mimetype;
                userData.profilePhotoOriginalName = path.basename(req.file.originalname).slice(0, 255);
                userData.profilePhotoSize = req.file.size;
            }

            const user = await User.create(userData);
            const accessToken = createAccessToken(user);

            user.lastLoginAt = new Date();
            await user.save();

            return res.status(201).json({
                success: true,
                message: 'Owner account registered successfully.',
                tokenType: 'Bearer',
                accessToken,
                expiresIn: process.env.JWT_EXPIRES_IN || '1h',
                user: {
                    id: user._id.toString(),
                    fullName: user.fullName,
                    email: user.email,
                    role: user.role,
                    hasPin: Boolean(user.pinHash)
                }
            });
        } catch (error) {
            if (error && error.code === 11000) {
                return res.status(409).json({ success: false, message: 'An account with this email already exists.' });
            }
            return next(error);
        }
    }
);

// POST /api/auth/login
/**
 * Owner sign-in with email and password. Only active owner accounts in the
 * `User` collection succeed; returns a generic 401 otherwise and a Bearer token
 * on success.
 */
router.post(
    '/login',
    loginLimiter,
    [
        body('email').isString().trim().isEmail(),
        body('password').isString().notEmpty().custom((p) => Buffer.byteLength(p, 'utf8') <= 72)
    ],
    async (req, res, next) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({ success: false, message: 'Please provide a valid email and password.' });
        }

        const email = req.body.email.trim().toLowerCase();
        const password = req.body.password;

        try {
            const user = await User.findOne({ email }).select('+passwordHash +pinHash');
            if (!user) {
                return res.status(401).json({ success: false, message: 'Invalid email or password.' });
            }

            const passwordIsValid = await comparePassword(password, user.passwordHash);
            if (!passwordIsValid || user.status !== 'active') {
                return res.status(401).json({ success: false, message: 'Invalid email or password.' });
            }

            const accessToken = createAccessToken(user);
            user.lastLoginAt = new Date();
            await user.save();

            return res.status(200).json({
                success: true,
                message: 'Login successful.',
                tokenType: 'Bearer',
                accessToken,
                expiresIn: process.env.JWT_EXPIRES_IN || '1h',
                user: {
                    id: user._id.toString(),
                    fullName: user.fullName,
                    email: user.email,
                    role: user.role,
                    hasPin: Boolean(user.pinHash)
                }
            });
        } catch (error) {
            return next(error);
        }
    }
);

// POST /api/auth/unified-login
/**
 * Single sign-in for every account type. Looks up the email in the owner
 * `User` collection first, then `VeterinaryUser`, verifies the password, and
 * returns a Bearer token plus `portal` ('owner' | 'veterinary') and `role`
 * ('owner' | 'veterinarian' | 'veterinary_staff' | 'veterinary') so the
 * frontend can route to the right dashboard. Generic 401 on any failure.
 */
router.post(
    '/unified-login',
    loginLimiter,
    [
        body('email').isString().trim().isEmail(),
        body('password').isString().notEmpty().custom((p) => Buffer.byteLength(p, 'utf8') <= 72)
    ],
    async (req, res, next) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({ success: false, message: 'Please provide a valid email and password.' });
        }

        const email = req.body.email.trim().toLowerCase();
        const password = req.body.password;

        try {
            // 1) Pet owner account.
            const owner = await User.findOne({ email }).select('+passwordHash +pinHash');
            if (owner) {
                const ok = owner.status === 'active' && await comparePassword(password, owner.passwordHash);
                if (!ok) {
                    return res.status(401).json({ success: false, message: 'Invalid email or password.' });
                }

                const accessToken = createAccessToken(owner);
                owner.lastLoginAt = new Date();
                await owner.save();

                return res.status(200).json({
                    success: true,
                    message: 'Login successful.',
                    tokenType: 'Bearer',
                    accessToken,
                    expiresIn: process.env.JWT_EXPIRES_IN || '1h',
                    portal: 'owner',
                    role: owner.role,
                    redirect: '/owner/dashboard.html',
                    user: {
                        id: owner._id.toString(),
                        fullName: owner.fullName,
                        email: owner.email,
                        role: owner.role,
                        hasPin: Boolean(owner.pinHash)
                    }
                });
            }

            // 2) Veterinary staff / veterinarian account.
            const staff = await VeterinaryUser.findByEmailWithPassword(email);
            if (staff) {
                const ok = staff.status === 'active' && await comparePassword(password, staff.passwordHash);
                if (!ok) {
                    return res.status(401).json({ success: false, message: 'Invalid email or password.' });
                }

                const accessToken = createAccessToken(staff);
                staff.lastLoginAt = new Date();
                await staff.save();

                return res.status(200).json({
                    success: true,
                    message: 'Login successful.',
                    tokenType: 'Bearer',
                    accessToken,
                    expiresIn: process.env.JWT_EXPIRES_IN || '1h',
                    portal: 'veterinary',
                    role: staff.role,
                    redirect: '/clinic/dashboard.html',
                    user: {
                        id: staff._id.toString(),
                        fullName: staff.fullName,
                        email: staff.email,
                        role: staff.role,
                        status: staff.status,
                        mustChangePassword: Boolean(staff.mustChangePassword),
                        hasPin: false
                    }
                });
            }

            // Unknown email.
            return res.status(401).json({ success: false, message: 'Invalid email or password.' });
        } catch (error) {
            return next(error);
        }
    }
);

// POST /api/auth/pin/login
// Lets a pet owner unlock the app with the PIN they saved in Settings instead
// of typing their email and password.
/**
 * Owner app-lock sign-in using email plus a 6-digit PIN. Only active owners with
 * a stored PIN hash succeed, and failures return one generic message.
 */
router.post(
    '/pin/login',
    pinLoginLimiter,
    [
        body('email').isString().trim().isEmail().withMessage('Please enter a valid email address.'),
        body('pin').isString().custom((value) => isValidPin(value))
            .withMessage('PIN must be exactly 6 digits.')
    ],
    async (req, res, next) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({
                success: false,
                message: `Please enter your email and a ${PIN_MIN_LENGTH}-digit PIN.`
            });
        }

        const email = req.body.email.trim().toLowerCase();
        const pin = req.body.pin;

        try {
            // Clinic System Settings: owner PIN fast unlock can be disabled.
            const clinicSettings = await ClinicSettings.getSettings();
            if (clinicSettings.allowOwnerPinUnlock === false) {
                return res.status(403).json({ success: false, message: 'Owner PIN unlock is disabled.' });
            }

            const user = await User.findOne({ email }).select('+pinHash');

            // Answer with one generic message so the endpoint cannot be used to
            // discover which accounts exist or which accounts have a PIN.
            const pinMatches = user
                && user.role === 'owner'
                && user.status === 'active'
                && Boolean(user.pinHash)
                ? await comparePin(pin, user.pinHash)
                : false;

            if (!pinMatches) {
                return res.status(401).json({
                    success: false,
                    message: 'Invalid email or PIN.'
                });
            }

            const accessToken = createAccessToken(user);
            user.lastLoginAt = new Date();
            await user.save();

            return res.status(200).json({
                success: true,
                message: 'PIN accepted.',
                tokenType: 'Bearer',
                accessToken,
                expiresIn: process.env.JWT_EXPIRES_IN || '1h',
                user: {
                    id: user._id.toString(),
                    fullName: user.fullName,
                    email: user.email,
                    role: user.role,
                    hasPin: true
                }
            });
        } catch (error) {
            return next(error);
        }
    }
);

// POST /api/auth/pin/reset
// "Forgot PIN" flow: the owner proves ownership with their email and password,
// then chooses a new PIN. Returns a fresh session because the credentials were
// verified successfully.
/**
 * "Forgot PIN" flow: verifies the owner's email and password, then stores a new
 * 6-digit PIN hash and returns a fresh Bearer token.
 */
router.post(
    '/pin/reset',
    pinResetLimiter,
    [
        body('email').isString().trim().isEmail().withMessage('Please enter a valid email address.'),
        body('password').isString().notEmpty()
            .custom((value) => Buffer.byteLength(value, 'utf8') <= 72)
            .withMessage('Password must be 72 bytes or fewer.'),
        body('pin').isString().custom((value) => isValidPin(value))
            .withMessage('PIN must be exactly 6 digits.')
    ],
    async (req, res, next) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({
                success: false,
                message: `Please enter your email, password, and a ${PIN_MIN_LENGTH}-digit PIN.`
            });
        }

        const email = req.body.email.trim().toLowerCase();
        const password = req.body.password;
        const pin = req.body.pin;

        try {
            // Clinic System Settings: owner PIN unlock can be disabled.
            const clinicSettings = await ClinicSettings.getSettings();
            if (clinicSettings.allowOwnerPinUnlock === false) {
                return res.status(403).json({ success: false, message: 'Owner PIN unlock is disabled.' });
            }

            const user = await User.findOne({ email }).select('+passwordHash +pinHash');

            const credentialsAreValid = user
                && user.role === 'owner'
                && user.status === 'active'
                ? await comparePassword(password, user.passwordHash)
                : false;

            if (!credentialsAreValid) {
                return res.status(401).json({
                    success: false,
                    message: 'Invalid email or password.'
                });
            }

            user.pinHash = await hashPin(pin);
            user.pinSetAt = new Date();
            await user.save();

            const accessToken = createAccessToken(user);

            return res.status(200).json({
                success: true,
                message: 'Your PIN has been reset.',
                tokenType: 'Bearer',
                accessToken,
                expiresIn: process.env.JWT_EXPIRES_IN || '1h',
                user: {
                    id: user._id.toString(),
                    fullName: user.fullName,
                    email: user.email,
                    role: user.role,
                    hasPin: true
                }
            });
        } catch (error) {
            return next(error);
        }
    }
);

// GET /api/auth/me
/**
 * Return the authenticated user's trusted profile, whether a PIN is set, and
 * the token expiry. Requires a valid Bearer token via `requireAuth`.
 */
router.get('/me', requireAuth, async (req, res, next) => {
    try {
        // pinHash is excluded from the default projection, so read it separately
        // and expose only a boolean to the client.
        const user = await User.findById(req.user.id).select('pinHash').lean();

        return res.status(200).json({
            success: true,
            user: req.user,
            hasPin: Boolean(user && user.pinHash),
            tokenExpiresAt: req.auth.expiresAt
        });
    } catch (error) {
        return next(error);
    }
});

module.exports = router;