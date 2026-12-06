// Pet age helpers.
//
// Age is never stored; it is derived from the pet's date of birth. A pet's age
// is measured in full years between its date of birth and a reference date
// (the registration date for a registered pet; "today" while a new pet is
// being registered). Calendar days are resolved in the clinic timezone so the
// answer matches what staff and owners see locally.
const { clinicDateString } = require('./clinicDate');

// Parse a `YYYY-MM-DD` calendar string into numeric parts.
function parseCalendarDateString(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

    if (!match) {
        return null;
    }

    return {
        year: Number(match[1]),
        month: Number(match[2]),
        day: Number(match[3])
    };
}

// Format an instant as a `YYYY-MM-DD` calendar date in the clinic timezone.
function calendarDateString(date) {
    const parsed = date instanceof Date ? date : new Date(date);

    if (Number.isNaN(parsed.getTime())) {
        return null;
    }

    return clinicDateString(parsed);
}

// Also accept a bare `YYYY-MM-DD` calendar string (no timezone shifting).
function calendarStringOf(value) {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
        return value.trim();
    }

    return calendarDateString(value);
}

/**
 * Full years between a date of birth and a reference date (defaults to now).
 * Returns `null` when the date of birth is missing, invalid, or in the future.
 *
 * @param {Date|string} dateOfBirth pet birth date (stored as UTC-midnight or `YYYY-MM-DD`)
 * @param {Date|string} [referenceDate] registration date / "today"
 * @returns {number|null} integer age in years, or null when unknown
 */
function calculateAge(dateOfBirth, referenceDate = new Date()) {
    if (!dateOfBirth) {
        return null;
    }

    const birth = parseCalendarDateString(calendarStringOf(dateOfBirth) || '');
    const reference = parseCalendarDateString(calendarStringOf(referenceDate) || '');

    if (!birth || !reference) {
        return null;
    }

    let years = reference.year - birth.year;

    // The birthday has not happened yet this year in the reference year.
    if (
        reference.month < birth.month ||
        (reference.month === birth.month && reference.day < birth.day)
    ) {
        years -= 1;
    }

    // A future date of birth yields no meaningful age.
    return years < 0 ? null : years;
}

/**
 * Age for a stored pet: full years from `dateOfBirth` to the pet's
 * registration date (`createdAt`, falling back to today). Null when the pet
 * has no date of birth.
 *
 * @param {{dateOfBirth?: Date|string|null, createdAt?: Date|string|null}} pet
 * @returns {number|null}
 */
function petAge(pet) {
    if (!pet || !pet.dateOfBirth) {
        return null;
    }

    const reference = pet.createdAt || new Date();

    return calculateAge(pet.dateOfBirth, reference);
}

// Human-readable label, e.g. "21 years", "1 year", "Unknown".
/**
 * Format an integer age for display, singular/plural aware.
 * @param {number|null} age
 * @param {string} [fallback] text when age is unknown
 */
function formatAge(age, fallback = 'Unknown') {
    if (age === null || age === undefined || Number.isNaN(Number(age))) {
        return fallback;
    }

    const years = Number(age);

    return `${years} ${years === 1 ? 'year' : 'years'} old`;
}

module.exports = {
    calculateAge,
    petAge,
    formatAge
};
