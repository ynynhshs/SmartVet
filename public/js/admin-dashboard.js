/**
 * Admin workspace controller.
 * Controls the administrator dashboard: overview, staff users, global devices,
 * audit logs, and system settings. Requires a logged-in account with the
 * `veterinarian` role (anything that passes the router-level
 * `requireAdministrator` gate).
 */

const petList = null; // Admin view; no pet list required.

const refreshOverviewButton = document.getElementById('refreshOverviewButton');
const ownerCount = document.getElementById('ownerCount');
const petCount = document.getElementById('petCount');
const deviceCount = document.getElementById('deviceCount');
const staffCount = document.getElementById('staffCount');
const sessionBadge = document.getElementById('sessionBadge');
const sessionMessage = document.getElementById('sessionMessage');
const logoutButton = document.getElementById('logoutButton');

const usersBody = document.getElementById('usersBody');
const usersMessage = document.getElementById('usersMessage');
const addUserButton = document.getElementById('addUserButton');
const statusFilter = document.getElementById('statusFilter');
const roleFilter = document.getElementById('roleFilter');

const devicesBody = document.getElementById('devicesBody');
const devicesMessage = document.getElementById('devicesMessage');
const deviceStatusFilter = document.getElementById('deviceStatusFilter');

const auditLogsBody = document.getElementById('auditLogsBody');
const auditLogsMessage = document.getElementById('auditLogsMessage');
const auditFilter = document.getElementById('auditFilter');

const saveSettingsButton = document.getElementById('saveSettingsButton');
const settingsMessage = document.getElementById('settingsMessage');

const sidebar = document.querySelector('.admin-sidebar');
const navItems = sidebar ? sidebar.querySelectorAll('.nav-item') : [];
const views = {
    overview: document.getElementById('overviewSection'),
    users: document.getElementById('usersSection'),
    devices: document.getElementById('devicesSection'),
    auditLogs: document.getElementById('auditLogsSection'),
    settings: document.getElementById('settingsSection')
};

const addUserForm = document.getElementById('addUserForm');
const addUserMessage = document.getElementById('addUserMessage');
const addUserFormWrap = document.getElementById('addUserFormWrap');
const cancelAddUser = document.getElementById('cancelAddUser');

const resetDialog = document.getElementById('resetDialog');
const resetUserId = document.getElementById('resetUserId');
const resetPassword = document.getElementById('resetPassword');
const resetConfirm = document.getElementById('resetConfirm');
const resetCancel = document.getElementById('resetCancel');
const resetDialogMessage = document.getElementById('resetDialogMessage');

let dashboardReady = false;
let currentUserIdForReset = null;

/** Returns the stored SmartVet session token, or null when signed out. */
function getToken() {
    return SmartVetSession.getToken();
}

/** Clears the stored session and redirects to the clinic login page. */
function logout() {
    SmartVetSession.clear();
    window.location.replace('/clinic/login.html');
}

/** Writes a message into an element and applies a message-type class. */
function showMessage(element, message, type = '') {
    if (!element) return;
    element.textContent = message;
    element.className = `message ${type}`.trim();
}

/** Performs an authenticated fetch, logging out on a 401, and throws on failure. */
async function apiRequest(url, options = {}) {
    const token = getToken();
    if (!token) {
        logout();
        throw new Error('Your session has expired. Please sign in again.');
    }

    const headers = {
        Accept: 'application/json',
        Authorization: 'Bearer ' + token,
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
        // Not JSON; report the status.
    }

    if (response.status === 401) {
        logout();
        throw new Error('Your session has expired. Please sign in again.');
    }

    if (!response.ok || data.success === false) {
        const fieldError = Array.isArray(data.errors) ? data.errors[0] : null;
        throw new Error(
            (fieldError && fieldError.message) ||
                data.message ||
                `Request failed (${response.status}).`
        );
    }

    return data;
}

/* ------------------------------------------------------------------ */
/* Navigation                                                          */
/* ------------------------------------------------------------------ */

function switchView(viewName) {
    if (!views[viewName]) return;
    Object.entries(views).forEach(([name, section]) => {
        const isActive = name === viewName;
        section.hidden = !isActive;
        section.classList.toggle('is-active', isActive);
    });
    navItems.forEach((button) => {
        const active = button.dataset.view === viewName;
        button.classList.toggle('active', active);
        if (active) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
    });
    if (viewName === 'users') loadUsers();
    if (viewName === 'devices') loadDevices();
    if (viewName === 'auditLogs') loadAuditLogs();
}


/* ------------------------------------------------------------------ */
/* Overview                                                              */
/* ------------------------------------------------------------------ */

async function loadOverview() {
    if (!dashboardReady) return;
    try {
        const data = await apiRequest('/api/clinic/admin/overview');
        const summary = data && data.systemOverview ? data.systemOverview : {};

        ownerCount.textContent = summary.registeredOwners?.toString() || '0';
        petCount.textContent = summary.registeredPets?.toString() || '0';
        deviceCount.textContent = summary.registeredDevices?.toString() || '0';
        staffCount.textContent = summary.veterinaryStaff?.toString() || '0';
        showMessage(sessionMessage, 'Overview refreshed.', 'success');
    } catch (error) {
        console.error('Unable to load overview:', error);
        showMessage(sessionMessage, error.message || 'Unable to load overview.', 'error');
    }
}

/* ------------------------------------------------------------------ */
/* Users                                                                 */
/* ------------------------------------------------------------------ */

async function loadUsers() {
    try {
        const data = await apiRequest('/api/clinic/admin/users');
        const accounts = Array.isArray(data.users) ? data.users : [];
        usersBody.innerHTML = '';
        if (accounts.length === 0) {
            usersBody.innerHTML = '<tr><td colspan="6" class="muted">No staff accounts yet.</td></tr>';
        } else {
            accounts.forEach((account) => {
                usersBody.appendChild(buildUserRow(account));
            });
        }
        showMessage(usersMessage, `Found ${accounts.length} staff account(s).`, 'success');
    } catch (error) {
        console.error('Unable to load staff accounts:', error);
        showMessage(usersMessage, error.message || 'Unable to load staff accounts.', 'error');
        usersBody.innerHTML =
            '<tr><td colspan="6" class="muted">Unable to load staff accounts.</td></tr>';
    }
}

function buildUserRow(account) {
    const row = document.createElement('tr');
    const roleLabel = account.role === 'veterinarian' ? 'Veterinarian' : 'Veterinary staff';
    const statusPill = account.status === 'active'
        ? `<span class="status-pill status-active">Active</span>`
        : `<span class="status-pill status-disabled">Disabled</span>`;

    row.innerHTML = `
        <td><strong>${escapeHtml(account.fullName || 'Unknown')}</strong></td>
        <td>${escapeHtml(account.email || '')}</td>
        <td>${roleLabel}</td>
        <td>${statusPill}</td>
        <td class="muted">${account.lastLoginAt ? formatDateTime(account.lastLoginAt) : '—'}</td>
        <td class="actions-column">
            <button type="button" class="secondary small" data-action="reset-password" data-id="${escapeAttr(account.id)}">Reset password</button>
            <button type="button" class="secondary small" data-action="remove" data-id="${escapeAttr(account.id)}">Remove</button>
        </td>
    `;

    row.querySelector('[data-action="reset-password"]').addEventListener('click', () => {
        currentUserIdForReset = account.id;
        resetUserId.value = account.id;
        resetDialogMessage.textContent = `New password for ${account.fullName}.`;
        resetDialog.hidden = false;
    });
    row.querySelector('[data-action="remove"]').addEventListener('click', async () => {
        if (await SmartVetModal.confirm(`Remove staff account ${account.fullName}?`)) {
            removeUser(account.id);
        }
    });

    return row;
}

async function addUser(data) {
    try {
        const response = await fetch('/api/clinic/admin/users', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                Authorization: 'Bearer ' + getToken()
            },
            body: JSON.stringify(data)
        });
        const result = await response.json();
        if (!response.ok || result.success === false) {
            throw new Error(result.message || 'Failed to create user.');
        }
        addUserForm.reset();
        showMessage(addUserMessage, result.message || 'User created.', 'success');
        loadUsers();
        return true;
    } catch (error) {
        showMessage(addUserMessage, error.message || 'Add user failed.', 'error');
        return false;
    }
}

async function removeUser(userId) {
    try {
        const response = await fetch(`/api/clinic/admin/users/${encodeURIComponent(userId)}`, {
            method: 'DELETE',
            headers: {
                Accept: 'application/json',
                Authorization: 'Bearer ' + getToken()
            }
        });
        const result = await response.json();
        if (!response.ok || result.success === false) {
            throw new Error(result.message || 'Failed to remove user.');
        }
        showMessage(usersMessage, result.message || 'User removed.', 'success');
        loadUsers();
    } catch (error) {
        showMessage(usersMessage, error.message || 'Failed to remove user.', 'error');
    }
}

/* ------------------------------------------------------------------ */
/* Devices                                                               */
/* ------------------------------------------------------------------ */

async function loadDevices() {
    try {
        const data = await apiRequest('/api/clinic/admin/devices');
        const devices = Array.isArray(data.devices) ? data.devices : [];
        devicesBody.innerHTML = '';
        if (devices.length === 0) {
            devicesBody.innerHTML = '<tr><td colspan="5" class="muted">No devices registered.</td></tr>';
        } else {
            devices.forEach((device) => {
                const pet = device.pet ? `${device.pet.name || '—'} (${device.pet.petCode || ''})` : '—';
                devicesBody.appendChild(buildDeviceRow(device, pet));
            });
        }
        showMessage(devicesMessage, `Found ${devices.length} device(s).`, 'success');
    } catch (error) {
        console.error('Unable to load devices:', error);
        showMessage(devicesMessage, error.message || 'Unable to load devices.', 'error');
        devicesBody.innerHTML = '<tr><td colspan="5" class="muted">Unable to load devices.</td></tr>';
    }
}

function buildDeviceRow(device, pet) {
    const row = document.createElement('tr');
    row.innerHTML = `
        <td><code>${escapeHtml(device.deviceCode || '')}</code></td>
        <td>${escapeHtml(device.deviceType || '')}</td>
        <td>${escapeHtml(pet || '')}</td>
        <td><span class="status-pill ${device.status === 'active' ? 'status-active' : device.status === 'revoked' ? 'status-disabled' : 'status-disabled'}">${escapeHtml(device.status || '')}</span></td>
        <td class="muted">${device.lastSeenAt ? formatDateTime(device.lastSeenAt) : '—'}</td>
    `;
    return row;
}

/* ------------------------------------------------------------------ */
/* Audit logs                                                            */
/* ------------------------------------------------------------------ */

async function loadAuditLogs() {
    try {
        const data = await apiRequest('/api/clinic/admin/audit-logs');
        const logs = Array.isArray(data.logs) ? data.logs : [];
        auditLogsBody.innerHTML = '';
        if (logs.length === 0) {
            auditLogsBody.innerHTML = '<tr><td colspan="5" class="muted">No audit entries.</td></tr>';
        } else {
            logs.forEach((log) => {
                auditLogsBody.appendChild(buildAuditRow(log));
            });
        }
        showMessage(auditLogsMessage, `Found ${logs.length} audit entry(s).`, 'success');
    } catch (error) {
        console.error('Unable to load audit logs:', error);
        showMessage(auditLogsMessage, error.message || 'Unable to load audit logs.', 'error');
        auditLogsBody.innerHTML = '<tr><td colspan="5" class="muted">Unable to load audit logs.</td></tr>';
    }
}

function buildAuditRow(log) {
    const row = document.createElement('tr');
    const actor = log.actor && typeof log.actor === 'object'
        ? log.actor.fullName
        : (log.actorUserId ? String(log.actorUserId) : 'System');
    row.innerHTML = `
        <td>${escapeHtml(log.action || '')}</td>
        <td>${escapeHtml(log.entityType || '')}</td>
        <td>${escapeHtml(log.source || '')}</td>
        <td class="muted">${escapeHtml(log.summary || '')}</td>
        <td class="muted">${formatDateTime(log.createdAt)}</td>
    `;
    return row;
}

/* ------------------------------------------------------------------ */
/* Settings                                                              */
/* ------------------------------------------------------------------ */

async function loadSettings() {
    try {
        const data = await apiRequest('/api/clinic/admin/settings');
        const settings = data && data.settings ? data.settings : {};
        document.getElementById('settingClinicName').value = settings.clinicName || '';
        document.getElementById('settingClinicEmail').value = settings.clinicEmail || '';
        document.getElementById('settingClinicPhone').value = settings.clinicPhone || '';
        document.getElementById('settingClinicAddress').value = settings.clinicAddress || '';
        document.getElementById('settingRequirePetVerification').checked = Boolean(settings.requirePetVerification);
        document.getElementById('settingAllowOwnerRegistration').checked = Boolean(settings.allowOwnerRegistration);
        document.getElementById('settingAllowOwnerPinUnlock').checked = Boolean(settings.allowOwnerPinUnlock);
        document.getElementById('settingReminderEnabled').checked = Boolean(settings.reminderEnabled);
        document.getElementById('settingReminderDaysBefore').value = settings.reminderDaysBefore ?? 7;
        document.getElementById('settingDeviceTelemetryEnabled').checked = Boolean(settings.deviceTelemetryEnabled);
        document.getElementById('settingMaxLoginAttempts').value = settings.maxLoginAttempts ?? 10;
        document.getElementById('settingSessionTimeoutMinutes').value = settings.sessionTimeoutMinutes ?? 60;
    } catch (error) {
        console.error('Unable to load settings:', error);
        showMessage(settingsMessage, error.message || 'Unable to load settings.', 'error');
    }
}

async function saveSettings() {
    const updates = {
        clinicName: document.getElementById('settingClinicName').value.trim(),
        clinicEmail: document.getElementById('settingClinicEmail').value.trim(),
        clinicPhone: document.getElementById('settingClinicPhone').value.trim(),
        clinicAddress: document.getElementById('settingClinicAddress').value.trim(),
        requirePetVerification: document.getElementById('settingRequirePetVerification').checked,
        allowOwnerRegistration: document.getElementById('settingAllowOwnerRegistration').checked,
        allowOwnerPinUnlock: document.getElementById('settingAllowOwnerPinUnlock').checked,
        reminderEnabled: document.getElementById('settingReminderEnabled').checked,
        reminderDaysBefore: Number(document.getElementById('settingReminderDaysBefore').value) || 7,
        deviceTelemetryEnabled: document.getElementById('settingDeviceTelemetryEnabled').checked,
        maxLoginAttempts: Number(document.getElementById('settingMaxLoginAttempts').value) || 10,
        sessionTimeoutMinutes: Number(document.getElementById('settingSessionTimeoutMinutes').value) || 60
    };

    try {
        const response = await fetch('/api/clinic/admin/settings', {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                Authorization: 'Bearer ' + getToken()
            },
            body: JSON.stringify(updates)
        });
        const result = await response.json();
        if (!response.ok || result.success === false) {
            throw new Error(result.message || 'Failed to save settings.');
        }
        showMessage(settingsMessage, result.message || 'Settings saved.', 'success');
    } catch (error) {
        showMessage(settingsMessage, error.message || 'Failed to save settings.', 'error');
    }
}

/* ------------------------------------------------------------------ */
/* Reset-password dialog                                                */
/* ------------------------------------------------------------------ */

async function resetUserPassword(userId, password) {
    try {
        const response = await fetch(`/api/clinic/admin/users/${encodeURIComponent(userId)}/password`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                Authorization: 'Bearer ' + getToken()
            },
            body: JSON.stringify({ password, mustChangePassword: true })
        });
        const result = await response.json();
        if (!response.ok || result.success === false) {
            throw new Error(result.message || 'Failed to reset password.');
        }
        return true;
    } catch (error) {
        throw new Error(error.message || 'Failed to reset password.');
    }
}

/* ------------------------------------------------------------------ */
/* Helpers                                                               */
/* ------------------------------------------------------------------ */

function escapeHtml(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function escapeAttr(value) {
    return escapeHtml(value);
}

function formatDateTime(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleString('en-PH', {
        year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit'
    });
}

/* ------------------------------------------------------------------ */
/* Initialisation                                                      */
/* ------------------------------------------------------------------ */

function init() {
    // Show the admin welcome heading with the signed-in name.
    const user = SmartVetSession.getUser();
    if (!user || !user.fullName) {
        showMessage(sessionMessage, 'Please sign in to continue.', 'error');
        sessionBadge.textContent = 'Not signed in';
        return;
    }
    sessionBadge.textContent = user.role === 'veterinarian' ? 'Administrator' : 'Staff';
    document.getElementById('welcomeHeading').textContent = `Admin workspace, ${user.fullName}`;
    document.getElementById('headerRole').textContent = user.role === 'veterinarian' ? 'Administrator' : 'Veterinary staff';

    dashboardReady = true;
    switchView('overview');
    loadOverview();
}

// Bind navigation.
navItems.forEach((button) => {
    button.addEventListener('click', () => switchView(button.dataset.view));
});

// Refresh overview.
refreshOverviewButton.addEventListener('click', () => { loadOverview(); });

// Save settings.
saveSettingsButton.addEventListener('click', saveSettings);

// Boot.
init();

// Log out.
logoutButton.addEventListener('click', logout);

// Show the add-user form.
addUserButton.addEventListener('click', () => {
    addUserFormWrap.hidden = false;
    addUserFormWrap.style.display = '';
});

// Close the add-user form.
cancelAddUser.addEventListener('click', () => {
    addUserFormWrap.hidden = true;
    addUserFormWrap.style.display = 'none';
});

// Expose for quick console debugging.
window.__admin = { loadUsers, loadDevices, loadAuditLogs, loadSettings, saveSettings, resetUserPassword, switchView };
