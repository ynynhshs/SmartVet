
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

/**
 * Read calendar parts (year, month, day, hour, minute) for an instant in a
 * given IANA time zone. Unknown zones fall back to UTC.
 *
 * @param {Date} date
 * @param {string} timeZone
 * @returns {{year:number, month:number, day:number, hour:number, minute:number}}
 */
function getZonedParts(date, timeZone) {
    let formatter;

    try {
        formatter = new Intl.DateTimeFormat('en-US', {
            timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23'
        });
    } catch {
        formatter = new Intl.DateTimeFormat('en-US', {
            timeZone: 'UTC',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23'
        });
    }

    const parts = {};
    for (const part of formatter.formatToParts(date)) {
        if (part.type !== 'literal') parts[part.type] = part.value;
    }

    return {
        year: Number(parts.year),
        month: Number(parts.month),
        day: Number(parts.day),
        hour: Number(parts.hour) % 24,
        minute: Number(parts.minute)
    };
}

/**
 * Convert a wall-clock time in `timeZone` to a UTC instant. Uses the offset
 * at the target time so daylight-saving transitions are approximated sanely.
 */
function zonedTimeToUtc(year, month, day, hour, minute, timeZone) {
    const utcGuess = Date.UTC(year, month - 1, day, hour, minute);

    let offsetMs = 0;
    try {
        const seen = getZonedParts(new Date(utcGuess), timeZone);
        const seenAsUtc = Date.UTC(seen.year, seen.month - 1, seen.day, seen.hour, seen.minute);
        offsetMs = seenAsUtc - utcGuess;
    } catch {
        offsetMs = 0;
    }

    return new Date(utcGuess - offsetMs);
}

/**
 * Compute the next upcoming feeding time for a schedule as an ISO-8601 UTC
 * string, or null when nothing is scheduled in the coming week.
 *
 * The schedule's `timeOfDay` (HH:mm) and `daysOfWeek` (0 = Sunday .. 6 =
 * Saturday) are interpreted in the schedule's `timezone` (default
 * Asia/Manila). Only instants strictly after `now` are returned.
 *
 * @param {{timeOfDay:string, daysOfWeek:number[], timezone?:string, isActive?:boolean}} schedule
 * @param {Date} [now]
 * @returns {string|null}
 */
function computeNextFeedAt(schedule, now = new Date()) {
    if (!schedule || schedule.isActive === false) return null;

    const match = /^([01]\d|2[0-3]):[0-5]\d$/.exec(String(schedule.timeOfDay || ''));
    if (!match) return null;

    const hour = Number(schedule.timeOfDay.slice(0, 2));
    const minute = Number(schedule.timeOfDay.slice(3, 5));
    const daysOfWeek = Array.isArray(schedule.daysOfWeek) ? schedule.daysOfWeek : [];
    if (daysOfWeek.length === 0) return null;

    const timeZone = schedule.timezone || 'Asia/Manila';
    const nowMs = now.getTime();
    const today = getZonedParts(now, timeZone);

    for (let offset = 0; offset <= 8; offset++) {
        // Date-only arithmetic on a synthetic UTC day is DST-safe.
        const day = new Date(Date.UTC(today.year, today.month - 1, today.day + offset));
        const weekday = day.getUTCDay();

        if (!daysOfWeek.includes(weekday)) continue;

        const candidate = zonedTimeToUtc(
            day.getUTCFullYear(),
            day.getUTCMonth() + 1,
            day.getUTCDate(),
            hour,
            minute,
            timeZone
        );

        if (candidate.getTime() > nowMs) {
            return candidate.toISOString();
        }
    }

    return null;
}

module.exports = {
    TIMEZONE_OFFSETS,
    computeFeedTimeUtc,
    computeNextFeedAt,
    getZonedParts,
    zonedTimeToUtc
};
