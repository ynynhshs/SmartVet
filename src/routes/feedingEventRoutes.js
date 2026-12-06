const express = require('express');
const mongoose = require('mongoose');
const crypto = require('crypto');
const { body } = require('express-validator');

const FeedingEvent = require('../models/FeedingEvent');
const Device = require('../models/Device');
const FeedingSchedule = require('../models/FeedingSchedule');
const AuditLog = require('../models/AuditLog');
const { attachActors } = require('../services/actorService');

const {
    requireAuth,
    authorizeRoles,
    requireDeviceAuth
} = require('../middleware/authMiddleware');

const router = express.Router();

const allowedStatuses = [
    'running',
    'completed',
    'failed',
    'cancelled',
    'tare'
];

// GET /api/clinic/feeding-events
// Retrieve the latest feeding events, optionally filtered by pet,
// feeder device, or feeding status.
/**
 * List the latest feeding events (max 200, newest first) for veterinary staff,
 * optionally filtered by pet, device or status; validates all query ids and the
 * status allow-list.
 */
router.get(
    '/',
    [
        requireAuth,
        authorizeRoles('veterinarian', 'veterinary_staff', 'veterinary')
    ],
    async (req, res, next) => {
    try {
        // Feeding history is veterinary staff only (vet, veterinary_staff, veterinary).
        if (!req.user || !['veterinarian', 'veterinary_staff', 'veterinary'].includes(req.user.role)) {
            return res.status(403).json({ success: false, message: 'Veterinary staff access only.' });
        }
        const filter = {};

        // Validate optional pet and device database IDs.
        for (const field of ['petId', 'deviceId']) {
            if (req.query[field] !== undefined) {
                if (
                    typeof req.query[field] !== 'string' ||
                    !mongoose.isValidObjectId(req.query[field])
                ) {
                    return res.status(400).json({
                        success: false,
                        message: `A valid ${field} is required.`
                    });
                }

                filter[field] = req.query[field];
            }
        }

        // Validate the optional status filter.
        if (req.query.status !== undefined) {
            if (
                typeof req.query.status !== 'string' ||
                !allowedStatuses.includes(req.query.status)
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid feeding event status.'
                });
            }

            filter.status = req.query.status;
        }

        const records = await FeedingEvent.find(filter)
            .populate('petId', 'name petCode species')
            .populate('deviceId', 'deviceCode deviceType status')
            .populate(
                'scheduleId',
                'timeOfDay date amountGrams timezone isActive'
            )
            .sort({ startedAt: -1 })
            .limit(200)
            .lean();

        await attachActors(records, 'triggeredBy');

        const events = records.map((event) => ({
            id: event._id.toString(),
            eventId: event.eventId,

            pet: event.petId ? {
                id: event.petId._id.toString(),
                name: event.petId.name,
                petCode: event.petId.petCode,
                species: event.petId.species
            } : null,

            feeder: event.deviceId ? {
                id: event.deviceId._id.toString(),
                deviceCode: event.deviceId.deviceCode,
                deviceType: event.deviceId.deviceType,
                status: event.deviceId.status
            } : null,

            schedule: event.scheduleId
                ? {
                    id: event.scheduleId._id.toString(),
                    timeOfDay: event.scheduleId.timeOfDay,
                    date: event.scheduleId.date,
                    amountGrams: event.scheduleId.amountGrams,
                    timezone: event.scheduleId.timezone,
                    isActive: event.scheduleId.isActive
                }
                : null,

            source: event.source,
            status: event.status,
            requestedGrams: event.requestedGrams,
            dispensedGrams: event.dispensedGrams,
            startedAt: event.startedAt,
            completedAt: event.completedAt,

            triggeredBy: event.triggeredBy
                ? {
                    id: event.triggeredBy._id.toString(),
                    fullName: event.triggeredBy.fullName
                }
                : null,

            failureReason: event.failureReason,
            createdAt: event.createdAt,
            updatedAt: event.updatedAt
        }));

        return res.status(200).json({
            success: true,
            count: events.length,
            events
        });
    } catch (error) {
        return next(error);
    }
})

// POST /api/clinic/feeding-events
// Records a dispense report from a registered feeder device. Authenticates
// the device via X-Device-Token (no JWT is needed from the hardware).
router.post(
    '/',
    [requireDeviceAuth],
    async (req, res, next) => {
        try {
            const body = req.body;

            if (!mongoose.isValidObjectId(body.petId)) {
                return res.status(400).json({ success: false, message: 'A valid petId is required.' });
            }
            if (!mongoose.isValidObjectId(body.deviceId)) {
                return res.status(400).json({ success: false, message: 'A valid deviceId is required.' });
            }
            // The authenticated device may only report events for itself.
            if (body.deviceId !== req.device._id.toString()) {
                return res.status(403).json({ success: false, message: 'deviceId does not match the authenticated device.' });
            }
            // Feeders are universal (not assigned to a pet). If a pet IS still
            // linked to this device, the event must reference that pet.
            if (req.device.petId && body.petId !== req.device.petId.toString()) {
                return res.status(403).json({ success: false, message: 'petId does not match the pet assigned to this device.' });
            }
            if (body.scheduleId !== undefined && body.scheduleId !== null && !mongoose.isValidObjectId(body.scheduleId)) {
                return res.status(400).json({ success: false, message: 'A valid scheduleId is required.' });
            }
            if (typeof body.requestedGrams !== 'number' || body.requestedGrams < 1 || body.requestedGrams > 5000) {
                return res.status(400).json({ success: false, message: 'requestedGrams must be a number between 1 and 5000.' });
            }
            if (typeof body.dispensedGrams !== 'number' || body.dispensedGrams < 0 || body.dispensedGrams > 5000) {
                return res.status(400).json({ success: false, message: 'dispensedGrams must be a number between 0 and 5000.' });
            }
            if (!['running', 'completed', 'failed', 'cancelled'].includes(body.status)) {
                return res.status(400).json({ success: false, message: 'Invalid status.' });
            }
            if (body.source !== 'scheduled' && body.source !== 'manual') {
                return res.status(400).json({ success: false, message: 'source must be scheduled or manual.' });
            }
            if (!body.startedAt || (typeof body.startedAt !== 'string' && !(body.startedAt instanceof Date)) || isNaN(new Date(body.startedAt))) {
                return res.status(400).json({ success: false, message: 'startedAt is required.' });
            }
            if (body.completedAt !== undefined && body.completedAt !== null && body.completedAt !== '' &&
                ((typeof body.completedAt !== 'string' && !(body.completedAt instanceof Date)) || isNaN(new Date(body.completedAt)))) {
                return res.status(400).json({ success: false, message: 'completedAt must be a valid Date.' });
            }

            // A scheduled event tied to a schedule must match that schedule.
            if (body.source === 'scheduled' && body.scheduleId !== undefined && body.scheduleId !== null) {
                const schedule = await FeedingSchedule.findOne({
                    _id: body.scheduleId,
                    petId: body.petId,
                    deviceId: body.deviceId
                });

                if (!schedule) {
                    return res.status(400).json({ success: false, message: 'The schedule does not belong to this feeder and pet.' });
                }

                if (Math.abs(Number(schedule.amountGrams) - Number(body.requestedGrams)) > 0.01) {
                    return res.status(400).json({ success: false, message: 'requestedGrams does not match the feeding schedule.' });
                }
            }

            const eventId = body.eventId || crypto.randomUUID();

            const event = await FeedingEvent.create({
                petId: body.petId,
                deviceId: body.deviceId,
                scheduleId: body.scheduleId,
                eventId,
                source: body.source,
                status: body.status,
                requestedGrams: body.requestedGrams,
                dispensedGrams: body.dispensedGrams,
                startedAt: body.startedAt,
                completedAt: body.completedAt,
                failureReason: body.status === 'failed' ? body.failureReason : undefined,
                triggeredBy: req.device.createdBy,
            });

            await AuditLog.create({
                actorUserId: req.device.createdBy,
                source: 'device',
                action: 'FEEDING_EVENT_RECORDED',
                entityType: 'feeding_event',
                entityId: event._id,
                summary: `Feeding event ${event.eventId} recorded by device ${req.device.deviceCode} for pet ${event.petId}.`
            });

            return res.status(201).json({
                success: true,
                message: 'Feeding event recorded.',
                event: {
                    id: event._id.toString(),
                    eventId,
                    status: event.status,
                    requestedGrams: event.requestedGrams,
                    dispensedGrams: event.dispensedGrams,
                    startedAt: event.startedAt,
                    completedAt: event.completedAt,
                    createdBy: { id: req.device.createdBy, fullName: req.device.createdBy.toString() }
                }
            });
        } catch (error) {
            if (error instanceof mongoose.Error.ValidationError) {
                return res.status(400).json({ success: false, message: 'The feeding event failed validation.' });
            }
            return next(error);
        }
    }
);

// POST /api/clinic/feeding-events/tare
// Vet asks a registered feeder to reset its scale to 0.0 g. Writes a tare event
// into the feeding history, flags the device so its next poll tares the load
// cell, and returns the feeder so the app can act on it.
router.post(
    '/tare',
    [
        requireAuth,
        authorizeRoles('veterinarian', 'veterinary_staff', 'veterinary'),
        body('deviceId')
            .isMongoId()
            .withMessage('A valid feeder database ID is required.')
    ],
    async (req, res, next) => {
        try {
            const { deviceId } = req.body;

            if (!mongoose.isValidObjectId(deviceId)) {
                return res.status(400).json({ success: false, message: 'A valid deviceId is required.' });
            }

            const device = await Device.findById(deviceId);

            if (!device) {
                return res.status(404).json({ success: false, message: 'Feeder device not found.' });
            }

            if (device.deviceType !== 'feeder') {
                return res.status(400).json({ success: false, message: 'Tare can only be requested for a feeder.' });
            }

            if (device.status !== 'active') {
                return res.status(409).json({ success: false, message: 'Feeder device is not active.' });
            }

            // Flag the device; its next schedule poll performs scale.tare()
            // and the flag is cleared once delivered.
            device.tareRequested = true;
            await device.save();

            const eventId = 'TARE-' + crypto.randomUUID();

            // Feeding events require an assigned pet; a tare on an unassigned
            // feeder is still delivered to the hardware but not logged as a
            // feeding event.
            let event = null;

            if (device.petId) {
                event = await FeedingEvent.create({
                    petId: device.petId,
                    deviceId: device._id,
                    eventId,
                    source: 'manual',
                    status: 'tare',
                    requestedGrams: 0,
                    dispensedGrams: 0,
                    triggeredBy: req.user.id
                });
            }

            await AuditLog.create({
                actorUserId: req.user.id,
                source: 'user',
                action: 'FEEDING_TARE_REQUESTED',
                entityType: event ? 'feeding_event' : 'device',
                entityId: event ? event._id : device._id,
                summary: `Veterinary staff requested a scale tare for feeder ${device.deviceCode}.`
            });

            return res.status(200).json({
                success: true,
                message: 'Scale tare requested for the feeder.',
                device: {
                    id: device._id.toString(),
                    deviceCode: device.deviceCode,
                    deviceType: device.deviceType,
                    status: device.status,
                    pet: device.petId ? { id: device.petId.toString(), name: null } : null
                },
                tareRequested: true
            });
        } catch (error) {
            if (error instanceof mongoose.Error.ValidationError) {
                return res.status(400).json({ success: false, message: 'The tare request failed validation.' });
            }
            return next(error);
        }
    }
);

module.exports = router;