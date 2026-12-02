
/**
 * Approximate UTC offset (minutes) for common timezones. Kept in sync with the
 * time-zone choices offered in the clinic dashboard.
 */
const TIMEZONE_OFFSETS = {
    'UTC': 0,
    'Asia/Manila': 480,
    'Asia/Tokyo': 540,
    'Asia/Singapore': 480,
    'Asia/Kuala_Lumpur': 480,
    'Asia/Dubai': 240,
    'America/New_York': -240,
    'America/Chicago': -300,
    'America/Los_Angeles': -420,
    'America/Toronto': -240,
    'America/Mexico_City': -360,
    'Europe/London': 0,
    'Europe/Paris': 60,
    'Europe/Berlin': 60,
    'Europe/Rome': 60,
    'Australia/Sydney': 600,
    'Australia/Melbourne': 600,
    'Pacific/Auckland': 720
};

/**
 * Convert a wall-clock time (HH:mm in the given timezone) to UTC (HH:mm).
 * Normalises to 0-1439 minutes so times wrap across midnight. The ESP32
 * feeder compares this UTC time against its RTC.
 *
 * @param {string} timeOfDay HH:mm in `timezone`.
 * @param {string} timezone IANA time-zone name; unknown zones are treated as UTC.
 * @returns {string} HH:mm in UTC.
 */
function computeFeedTimeUtc(timeOfDay, timezone) {
    const [h, m] = String(timeOfDay).split(':').map(Number);
    let totalMinutes = h * 60 + m;
    const offsetMinutes = TIMEZONE_OFFSETS[timezone] || 0;
    let utcMinutes = totalMinutes - offsetMinutes;
    utcMinutes = ((utcMinutes % 1440) + 1440) % 1440;
    return String(Math.floor(utcMinutes / 60)).padStart(2, '0') + ':' +
        String(utcMinutes % 60).padStart(2, '0');
}

module.exports = {
    TIMEZONE_OFFSETS,
    computeFeedTimeUtc
};
