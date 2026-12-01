const petList = document.getElementById('petList');
const listMessage = document.getElementById('listMessage');
const sessionMessage = document.getElementById('sessionMessage');
const welcomeHeading = document.getElementById('welcomeHeading');
const refreshButton = document.getElementById('refreshButton');
const logoutButton = document.getElementById('logoutButton');

const sessionBadge = document.getElementById('sessionBadge');
const pendingCount = document.getElementById('pendingCount');
const approvedCount = document.getElementById('approvedCount');

const registeredPetsCount = document.getElementById('registeredPetsCount');
const overdueVaccineCount = document.getElementById('overdueVaccineCount');
const dueSoonVaccineCount = document.getElementById('dueSoonVaccineCount');

// Overall vaccination status donut elements.
const vaccinationStatusDonut = document.getElementById('vaccinationStatusDonut');
const vaccinationStatusTotal = document.getElementById('vaccinationStatusTotal');
const vaccinationStatusUpToDate = document.getElementById('vaccinationStatusUpToDate');
const vaccinationStatusDueSoon = document.getElementById('vaccinationStatusDueSoon');
const vaccinationStatusOverdue = document.getElementById('vaccinationStatusOverdue');
const registrationTrendChart = document.getElementById('registrationTrendChart');
const registrationTrendSummary = document.getElementById('registrationTrendSummary');

const approvalResultContainer = document.getElementById(
    'approvalResultContainer'
);

const approvedPetSelect = document.getElementById('approvedPetSelect');
const selectedPetInfo = document.getElementById('selectedPetInfo');
const vaccinationForm = document.getElementById('vaccinationForm');
const vaccinationMessage = document.getElementById('vaccinationMessage');
const vaccinationHistory = document.getElementById('vaccinationHistory');

const feedingStatusFilter = document.getElementById('feedingStatusFilter');
const refreshFeedingEventsButton = document.getElementById('refreshFeedingEventsButton');
const feedingEventsHistory = document.getElementById('feedingEventsHistory');


// Device Management elements
const deviceRegistrationForm = document.getElementById('deviceRegistrationForm');
const deviceCodeInput = document.getElementById('deviceCodeInput');
const deviceTypeInput = document.getElementById('deviceTypeInput');
const devicePetSelect = document.getElementById('devicePetSelect');
const deviceFirmwareVersionInput = document.getElementById('deviceFirmwareVersionInput');
const deviceDescriptionInput = document.getElementById('deviceDescriptionInput');
const registerDeviceButton = document.getElementById('registerDeviceButton');
const deviceRegistrationMessage = document.getElementById('deviceRegistrationMessage');

const deviceTokenPanel = document.getElementById('deviceTokenPanel');
const deviceTokenOutput = document.getElementById('deviceTokenOutput');
const copyDeviceTokenButton = document.getElementById('copyDeviceTokenButton');

const refreshDevicesButton = document.getElementById('refreshDevicesButton');
const devicesList = document.getElementById('devicesList');

const clinicReportForm = document.getElementById('clinicReportForm');
const clinicReportType = document.getElementById('clinicReportType');
const clinicReportFrom = document.getElementById('clinicReportFrom');
const clinicReportTo = document.getElementById('clinicReportTo');
const clinicReportMessage = document.getElementById('clinicReportMessage');
const clinicReportResults = document.getElementById('clinicReportResults');
const runClinicReportButton = document.getElementById('runClinicReportButton');
const exportClinicReportButton = document.getElementById('exportClinicReportButton');

// QR Pet Identification elements
const qrCameraVideo = document.getElementById('qrCameraVideo');
const qrScannerCanvas = document.getElementById('qrScannerCanvas');
const qrScannerStatus = document.getElementById('qrScannerStatus');
const qrScanAnotherButton = document.getElementById('qrScanAnotherButton');

const qrPetProfilePanel = document.getElementById('qrPetProfilePanel');
const qrPetPhoto = document.getElementById('qrPetPhoto');
const qrPetName = document.getElementById('qrPetName');
const qrPetCode = document.getElementById('qrPetCode');
const qrPetSpecies = document.getElementById('qrPetSpecies');
const qrPetBreed = document.getElementById('qrPetBreed');
const qrPetSex = document.getElementById('qrPetSex');
const qrPetDateOfBirth = document.getElementById('qrPetDateOfBirth');
const qrPetColor = document.getElementById('qrPetColor');
const qrPetOwnerName = document.getElementById('qrPetOwnerName');
const qrPetStatusBadge = document.getElementById('qrPetStatusBadge');

// QR Owner Details modal
const qrOwnerDetailsButton = document.getElementById('qrOwnerDetailsButton');
const qrOwnerDetailsDialog = document.getElementById('qrOwnerDetailsDialog');

// QR Vaccination Record modal
const qrAddVaccinationButton = document.getElementById(
    'qrAddVaccinationButton'
);
const qrVaccinationRecordDialog = document.getElementById(
    'qrVaccinationRecordDialog'
);
const qrVaccinationForm = document.getElementById('qrVaccinationForm');
const qrVaccinationPetName = document.getElementById('qrVaccinationPetName');
const qrVaccinationMessage = document.getElementById('qrVaccinationMessage');
const qrSaveVaccinationButton = document.getElementById(
    'qrSaveVaccinationButton'
);

// QR Vaccination History modal
const qrVaccinationHistoryButton = document.getElementById(
    'qrVaccinationHistoryButton'
);
const qrVaccinationHistoryDialog = document.getElementById(
    'qrVaccinationHistoryDialog'
);
const qrHistoryPetName = document.getElementById('qrHistoryPetName');
const qrVaccinationHistoryList = document.getElementById(
    'qrVaccinationHistoryList'
);

const qrOwnerName = document.getElementById('qrOwnerName');
const qrOwnerEmail = document.getElementById('qrOwnerEmail');
const qrOwnerPhone = document.getElementById('qrOwnerPhone');
const qrOwnerDateOfBirth = document.getElementById('qrOwnerDateOfBirth');
const qrOwnerGender = document.getElementById('qrOwnerGender');
const qrOwnerCivilStatus = document.getElementById('qrOwnerCivilStatus');
const qrOwnerNationality = document.getElementById('qrOwnerNationality');
const qrOwnerGovId = document.getElementById('qrOwnerGovId');
const qrOwnerOccupation = document.getElementById('qrOwnerOccupation');
const qrOwnerAddress = document.getElementById('qrOwnerAddress');
const qrOwnerPermanentAddress = document.getElementById('qrOwnerPermanentAddress');
const qrOwnerMailButton = document.getElementById('qrOwnerMailButton');
const qrOwnerPhoto = document.getElementById('qrOwnerPhoto');
const qrOwnerPhotoPlaceholder = document.getElementById('qrOwnerPhotoPlaceholder');

if (qrOwnerMailButton) {
    qrOwnerMailButton.addEventListener('click', () => {
        const email = (qrOwnerEmail?.textContent || '').trim();
        if (email && email !== 'Not provided') {
            window.location.href = `mailto:${email}`;
        }
    });
}



let qrCameraStream = null;
let qrAnimationFrameId = null;
let qrScanBusy = false;
let currentQrPet = null;
let qrPetPhotoObjectUrl = null;

const deviceManagementMessage = document.getElementById('deviceManagementMessage');

const refreshApprovedPetsButton = document.getElementById(
    'refreshApprovedPetsButton'
);
const refreshHistoryButton = document.getElementById('refreshHistoryButton');
const saveVaccinationButton = document.getElementById(
    'saveVaccinationButton'
);

const administeredDateInput = document.getElementById('administeredDate');
const nextDueDateInput = document.getElementById('nextDueDate');

const navigationButtons = document.querySelectorAll('.nav-item[data-view]');
const quickActionButtons = document.querySelectorAll('[data-view-target]');

const views = {
    overview: document.getElementById('overviewSection'),
    pending: document.getElementById('pendingSection'),
    vaccinations: document.getElementById('vaccinationSection'),
    feedingEvents: document.getElementById('feedingEventsSection'),
    feedingSchedules: document.getElementById('feedingSchedulesSection'),
    qrScanner: document.getElementById('qrScannerSection'),
    devices: document.getElementById('devicesSection'),
    reports: document.getElementById('reportsSection'),
    userManagement: document.getElementById('userManagementSection'),
    settings: document.getElementById('settingsSection'),
    deviceRegistry: document.getElementById('deviceRegistrySection'),
    auditLogs: document.getElementById('auditLogsSection')
};

let dashboardReady = false;
let approvedPets = [];

/** Returns the stored SmartVet session token, or an empty value when signed out. */
function getToken() {
    return SmartVetSession.getToken();
}

/** Clears the stored session and redirects the browser to the clinic login page. */
function logout() {
    SmartVetSession.clear();
    window.location.replace('/clinic/login.html');
}

/** Writes a message into an element and applies a message-type class; no-op when the element is missing. */
function showMessage(element, message, type = '') {
    if (!element) return;

    element.textContent = message;
    element.className = `message ${type}`.trim();
}

/** Performs an authenticated fetch against the clinic API, attaches the bearer token, logs out on a 401, and throws the first field error or server message on failure. */
async function apiRequest(url, options = {}) {
    const token = getToken();

    if (!token) {
        logout();
        throw new Error('Your session has expired. Please sign in again.');
    }

    const headers = {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers
    };

    const response = await fetch(url, {
        ...options,
        headers
    });

    let data = {};

    try {
        data = await response.json();
    } catch {
        // Report a readable error if the server response is not JSON.
    }

    if (response.status === 401) {
        logout();
        throw new Error('Your session has expired. Please sign in again.');
    }

    if (!response.ok || data.success === false) {
        // Validation failures carry per-field messages; show the first one
        // instead of the generic summary so the problem is obvious.
        const fieldError = Array.isArray(data.errors) ? data.errors[0] : null;

        throw new Error(
            (fieldError && fieldError.message) ||
                data.message ||
                `Request failed (${response.status}).`
        );
    }

    return data;
}

/** Creates an element with the given tag and text, optionally assigns a class, appends it to parent, and returns it. */
function addText(parent, tag, text, className = '') {
    const element = document.createElement(tag);
    element.textContent = text;

    if (className) {
        element.className = className;
    }

    parent.appendChild(element);
    return element;
}

/** Creates a type="button" button with a label, class, and click handler, and returns it. */
function createButton(label, className, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.className = className;
    button.addEventListener('click', onClick);
    return button;
}

/** Formats a date value for display, returning "Not provided" for empty values and "Not available" for invalid dates. */
function formatDate(value) {
    if (!value) return 'Not provided';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return 'Not available';
    }

    return date.toLocaleDateString();
    
}

/** Formats a timestamp in Asia/Manila time, returning "Not recorded" for empty values and "Not available" for invalid dates. */
function formatDateTime(value) {
    if (!value) return 'Not recorded';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return 'Not available';
    }

    return date.toLocaleString('en-PH', {
        timeZone: 'Asia/Manila',
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
    });
}

/** Formats a date value for display, returning a human-readable relative time string. */
function formatRelativeTime(value) {
    if (!value) return 'Not provided';

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Not available';

    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHour = Math.floor(diffMin / 60);
    const diffDay = Math.floor(diffHour / 24);

    if (diffSec < 60) return 'Just now';
    if (diffMin < 60) return `${diffMin} minute${diffMin === 1 ? '' : 's'} ago`;
    if (diffHour < 24) return `${diffHour} hour${diffHour === 1 ? '' : 's'} ago`;
    if (diffDay < 7) return `${diffDay} day${diffDay === 1 ? '' : 's'} ago`;

    return date.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: '2-digit' });
}

/** Returns a Date as a local YYYY-MM-DD string, defaulting to today. */
function localDateString(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
}

/** Rebuilds the device form's pet dropdown from approvedPets, preserving the previous selection when it still exists. */
function populateDevicePetOptions() {
    if (!devicePetSelect) return;

    const previousPetId = devicePetSelect.value;

    devicePetSelect.replaceChildren();

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'No pet assigned';
    devicePetSelect.appendChild(placeholder);

    approvedPets.forEach((pet) => {
        const option = document.createElement('option');

        option.value = pet.id;
        option.textContent =
            `${pet.petCode || 'No Pet ID'} — ${pet.name} (${pet.species})`;

        devicePetSelect.appendChild(option);
    });

    if (approvedPets.some((pet) => pet.id === previousPetId)) {
        devicePetSelect.value = previousPetId;
    }
}

/* Sidebar navigation */


/** Shows the requested dashboard section, updates the sidebar active state, and lazy-loads (or stops) the data each view needs. */
function switchView(viewName) {
    if (!views[viewName]) return;

    // Show the selected section and hide the others.
    Object.entries(views).forEach(([name, section]) => {
        const isActive = name === viewName;

        section.hidden = !isActive;
        section.classList.toggle('is-active', isActive);
    });

    // Update the sidebar's selected navigation item.
    navigationButtons.forEach((button) => {
        const isActive = button.dataset.view === viewName;

        button.classList.toggle('active', isActive);

        if (isActive) {
            button.setAttribute('aria-current', 'page');
        } else {
            button.removeAttribute('aria-current');
        }
    });

    // Load the appropriate records when opening a section.
    if (!dashboardReady) return;

    // Start the scanner when its workspace opens.
    // Stop the camera when the user leaves the workspace.
    if (viewName === 'qrScanner') {
        startQrScanner();
    } else {
        stopQrScanner();
    }

    if (viewName === 'pending') {
        loadPendingPets();
    }

    if (viewName === 'vaccinations') {
        if (approvedPets.length === 0) {
            loadApprovedPets();
        } else {
            loadVaccinationHistory(approvedPetSelect.value);
        }
    }

    if (viewName === 'feedingEvents') {
    loadFeedingEvents();
}

    if (viewName === 'feedingSchedules') {
    loadFeedingSchedules();
}

if (viewName === 'devices') {
    populateDevicePetOptions();
    loadDevices();
}

    if (viewName === 'reports') {
        loadClinicReport();
    }

    if (viewName === 'userManagement') {
        loadVeterinaryUsers();
    }

    if (viewName === 'settings') {
        loadSystemSettings();
    }

    if (viewName === 'deviceRegistry') {
        loadDeviceRegistry();
    }

    if (viewName === 'auditLogs') {
        loadAuditLogs();
    }

}


navigationButtons.forEach((button) => {
    button.addEventListener('click', () => {
        switchView(button.dataset.view);
    });
});

quickActionButtons.forEach((button) => {
    button.addEventListener('click', () => {
        switchView(button.dataset.viewTarget);
    });
});

/* Overview statistics */

/** Updates the pending-registration counter when its element exists. */
function updatePendingCount(count) {
    if (pendingCount) {
        pendingCount.textContent = String(count);
    }
}

/** Updates the approved-pet counter text. */
function updateApprovedCount(count) {
    approvedCount.textContent = String(count);
}

/** Asynchronously draws the overall vaccination status ring: one slice per category sized as a
 * share of every registered pet, with the total centred and counts in the legend. */
async function loadDashboardOverview() {
    if (!dashboardReady) return;

    try {
        const data = await apiRequest('/api/clinic/dashboard-overview');

        if (!data || !data.summary) {
            throw new Error('The dashboard overview data is unavailable.');
        }

        registeredPetsCount.textContent =
            String(data.summary.registeredPets ?? 0);

        pendingCount.textContent =
            String(data.summary.pendingReview ?? 0);

        overdueVaccineCount.textContent =
            String(data.summary.overdueVaccines ?? 0);

        dueSoonVaccineCount.textContent =
            String(data.summary.dueSoonVaccines ?? 0);

        // Render pending approvals queue.
        await loadPendingApprovals();
        await loadRecentPatientHistory();
    } catch (error) {
        console.error('Unable to load clinic dashboard overview:', error);
    }
}

/** Fetches pending registrations and renders them into the approvals queue. */
async function loadPendingApprovals() {
    if (!dashboardReady) return;

    const container = document.getElementById('pendingApprovalsList');
    const listMessage = document.getElementById('listMessage');

    if (!container) return;

    try {
        const data = await apiRequest('/api/clinic/pets/pending');
        const pets = Array.isArray(data.pets) ? data.pets : [];

        if (pets.length === 0) {
            container.innerHTML = '<p class="muted">No pending approvals yet.</p>';
            return;
        }

        container.replaceChildren();
        pets.forEach((pet) => {
            container.appendChild(createPetCard(pet));
        });

        showMessage(listMessage, `${pets.length} pending approval(s) found.`, 'success');
    } catch (error) {
        container.innerHTML = '<p class="muted">Unable to load pending approvals.</p>';
        showMessage(listMessage, error.message || 'Unable to load pending approvals.', 'error');
    }
}

/** Fetches recent patient history and renders the activity feed. */
async function loadRecentPatientHistory() {
    if (!dashboardReady) return;

    const container = document.getElementById('recentPatientHistory');
    const listMessage = document.getElementById('listMessage');

    if (!container) return;

    try {
        // The dashboard overview already includes up to 10 recent audit logs.
        const data = await apiRequest('/api/clinic/dashboard-overview');
        const recentActivity = Array.isArray(data.recentActivity)
            ? data.recentActivity
            : [];

        if (recentActivity.length === 0) {
            container.innerHTML = '<p class="muted">No recent activity yet.</p>';
            return;
        }

        container.replaceChildren();
        recentActivity.forEach((item) => {
            container.appendChild(createActivityItem(item));
        });

        showMessage(listMessage, 'Recent clinic activity loaded.', 'success');
    } catch (error) {
        container.innerHTML = '<p class="muted">Unable to load recent activity.</p>';
        showMessage(listMessage, error.message || 'Unable to load recent activity.', 'error');
    }
}

/* Pending registrations */

/** Builds a pending-registration card (photo, details, owner, status, and approve/verify actions) and returns the article element. */
function createPetCard(pet) {
    const card = document.createElement('article');
    card.className = 'pet-card';

    if (pet.hasPhoto) {
        const photo = document.createElement('img');
        photo.className = 'pending-pet-photo';
        photo.alt = `${pet.name || 'Pet'} photo`;
        photo.loading = 'lazy';

        const token = getToken();

        fetch(`/api/clinic/pets/${encodeURIComponent(pet.id)}/photo`, {
            headers: {
                Accept: 'image/jpeg, image/png, image/webp',
                Authorization: 'Bearer ' + token
            }
        })
            .then(response => {
                if (!response.ok) {
                    throw new Error('Unable to load pet photo.');
                }
                return response.blob();
            })
            .then(blob => {
                photo.src = URL.createObjectURL(blob);
            })
            .catch(() => {
                photo.alt = 'Pet photo unavailable';
                photo.classList.add('pet-photo-unavailable');
            });

        card.appendChild(photo);
    }

    addText(card, 'h3', pet.name || 'Unnamed pet');
    addText(card, 'p', `Species: ${pet.species || 'Not provided'}`);
    addText(card, 'p', `Breed: ${pet.breed || 'Not provided'}`);
    addText(card, 'p', `Sex: ${pet.sex || 'Not provided'}`);
    addText(card, 'p', `Date of birth: ${formatDate(pet.dateOfBirth)}`);
    addText(card, 'p', `Color: ${pet.color || 'Not provided'}`);

    const owner = pet.owner || pet.ownerUserId;

    if (owner && typeof owner === 'object') {
        addText(card, 'p', `Owner: ${owner.fullName || 'Not available'}`);
        addText(card, 'p', `Owner email: ${owner.email || 'Not available'}`);
    } else {
        addText(card, 'p', 'Owner information is unavailable.');
    }

    const status = addText(
        card,
        'span',
        pet.registrationStatus || 'pending',
        'status'
    );

    status.setAttribute('aria-label', 'Registration status');

    const actions = document.createElement('div');
    actions.className = 'pet-actions';

    actions.appendChild(
        createButton(
            'Approve registration',
            'primary',
            () => approvePet(pet.id, actions)
        )
    );

    actions.appendChild(
        createButton(
            'Needs verification',
            'warning',
            () => requestVerification(pet.id, actions)
        )
    );

    actions.appendChild(
        createButton(
            'View Owner Details',
            'secondary',
            () => openQrOwnerDetails(pet)
        )
    );

    card.appendChild(actions);
    return card;
}

/** Builds a recent patient history item (icon, time, and description) and returns the article element. */
function createActivityItem(item) {
    const activity = document.createElement('article');
    activity.className = 'activity-item';

    const icon = document.createElement('div');
    icon.className = 'activity-icon';

    const glyph = (item.action || '').toLowerCase();
    if (glyph.includes('approve') || glyph.includes('registration')) {
        icon.textContent = '✅';
    } else if (glyph.includes('vaccination') || glyph.includes('vaccine') || glyph.includes('administered')) {
        icon.textContent = '💉';
    } else if (glyph.includes('check-in') || glyph.includes('vis') || glyph.includes('visit')) {
        icon.textContent = '📋';
    } else if (glyph.includes('medication') || glyph.includes('prescript') || glyph.includes('auto')) {
        icon.textContent = '💊';
    } else if (glyph.includes('review')) {
        icon.textContent = '👁️';
    } else if (glyph.includes('register') || glyph.includes('sign')) {
        icon.textContent = '📝';
    } else {
        icon.textContent = '•';
    }

    const body = document.createElement('div');
    body.className = 'activity-body';

    const time = document.createElement('div');
    time.className = 'activity-time';
    time.textContent = formatRelativeTime(item.date);

    const text = document.createElement('div');
    text.className = 'activity-text';
    text.innerHTML = `<b>${escapeHtml((item.pet && item.pet.name) || 'Unknown pet')}</b> — ${escapeHtml(item.details || item.action || 'Activities recorded')}`;

    body.appendChild(time);
    body.appendChild(text);
    activity.appendChild(icon);
    activity.appendChild(body);
    return activity;
}

/* ==========================================
   QR Scanner (Pet Identification)
   ========================================== */

/** Starts the camera and begins scanning for pet QR codes. */
function startQrScanner() {
    const video = document.getElementById('qrCameraVideo');
    const status = document.getElementById('qrScannerStatus');
    const canvas = document.getElementById('qrScannerCanvas');

    status.textContent = 'Requesting camera access...';
    status.className = 'message info';

    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        .then(stream => {
            video.srcObject = stream;
            video.play();

            status.textContent = 'Camera active. Point at a QR code.';
            status.className = 'message success';
            status.classList.add('show');

            scanLoop();
        })
        .catch(error => {
            console.error('Camera error:', error);
            status.textContent =
                'Camera unavailable. ' + (error.message || 'Please allow camera access and reload.');
            status.className = 'message error';
        });
}

/** Stops the camera and clears the scan state. */
function stopQrScanner() {
    const video = document.getElementById('qrCameraVideo');
    const canvas = document.getElementById('qrScannerCanvas');

    if (video.srcObject) {
        video.srcObject.getTracks().forEach(track => track.stop());
        video.srcObject = null;
    }

    if (canvas) {
        canvas.hidden = true;
    }

    const status = document.getElementById('qrScannerStatus');
    if (status) {
        status.textContent = 'Scanning paused.';
    }
}

/** Continuously scans frames for a QR code. */
async function scanLoop() {
    const video = document.getElementById('qrCameraVideo');
    const canvas = document.getElementById('qrScannerCanvas');
    const context = canvas.getContext('2d');
    const status = document.getElementById('qrScannerStatus');

    if (!video || !canvas || !context) return;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    while (video.srcObject) {
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = context.getImageData(0, 0, canvas.width, canvas.height);

        const code = jsQR(imageData.data, canvas.width, canvas.height, {
            inversion: 'preparedForUse'
        });

        if (code) {
            // Stop scanning and process the result.
            if (video.srcObject) {
                video.srcObject.getTracks().forEach(track => track.stop());
            }

            const result = document.createElement('div');
            result.className = 'qr-result';
            result.textContent = 'QR found: ' + code.data;
            status.textContent = 'Found: ' + code.data;
            status.className = 'message success';

            // Hide the scanner and show the result panel.
            const scannerSection = document.getElementById('qrScannerSection');
            if (scannerSection) {
                scannerSection.hidden = true;
            }

            // Show the pet profile panel (or a placeholder).
            const profilePanel = document.getElementById('qrPetProfilePanel');
            if (profilePanel) {
                profilePanel.hidden = false;
                profilePanel.textContent = 'Pet found via QR: ' + code.data;
            }

            break;
        }

        // Continue scanning.
        await new Promise(resolve => setTimeout(resolve, 200));
    }
}

// Bind the logout button click handler.
logoutButton.addEventListener('click', logout);
