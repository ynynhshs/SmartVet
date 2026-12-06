
/**
 * Feeding-portion calculator.
 *
 * Daily food amount (grams) is derived automatically from a pet's breed and
 * age; veterinary staff do not enter it by hand. A large breed such as a
 * Pit Bull receives ~600 g as an adult, scaled down for puppies/seniors and
 * up/down by size class.
 */

// Breed-size classes (lower-case substrings). Checked in order.
const GIANT_BREEDS = [
    'great dane', 'mastiff', 'saint bernard', 'st. bernard', 'newfoundland',
    'bernese', 'kuvasz', 'leonberger', 'irish wolfhound', 'tibetan mastiff',
    'cane corso', 'neapolitan'
];

const LARGE_BREEDS = [
    'pitbull', 'pit bull', 'pit-bull', 'american pit', 'staffordshire',
    'amstaff', 'rottweiler', 'german shepherd', 'shepherd', 'labrador',
    'golden retriever', 'golden', 'retriever', 'husky', 'malamute', 'doberman',
    'boxer', 'dane', 'ridgeback', 'weimaraner', 'vizsla', 'dalmatian',
    'greyhound', 'great pyrenees', 'pyrenees', 'chow', 'akita', 'kelpie',
    'border collie', 'australian shepherd', 'aussie', 'shepherd', 'shar pei',
    'bloodhound', 'coonhound', 'hound', 'catahoula', 'samoyed', 'lab'
];

const SMALL_BREEDS = [
    'chihuahua', 'pomeranian', 'maltese', 'yorkshire', 'yorkie', 'shih tzu',
    'lhasa', 'pug', 'dachshund', 'beagle', 'bichon', 'cairn', 'schnauzer',
    'miniature', 'min pin', 'pekingese', 'havanese', 'maltipoo', 'cocker',
    'french bulldog', 'frenchie', 'boston', 'italian greyhound', 'whippet',
    'scottish terrier', 'westie', 'west highland', 'jack russell', 'rat terrier',
    'corgi', 'sheltie', 'shetland', 'brussels', 'chinese crested', 'mixed small'
];

const TINY_BREEDS = [
    'toy', 'teacup', 'chihuahua', 'pomeranian', 'maltese', 'yorkshire',
    'yorkie', 'pug', 'shih tzu', 'lhasa', 'min pin', 'pekingese', 'havanese',
    'italian greyhound', 'chinese crested', 'toy poodle'
];

// Daily grams for an adult at age factor 1.0, by size class.
const BASE_GRAMS = {
    tiny: 70,
    small: 110,
    medium: 180,
    large: 600,
    giant: 800
};

/**
 * Classify a breed string into tiny|small|medium|large|giant.
 * Non-dog species default to small unless a size keyword matches.
 */
function feedingBreedSize(breed, species) {
    const text = String(breed || '').toLowerCase().trim();

    if (TINY_BREEDS.some((k) => text.includes(k))) return 'tiny';
    if (GIANT_BREEDS.some((k) => text.includes(k))) return 'giant';
    if (LARGE_BREEDS.some((k) => text.includes(k))) return 'large';
    if (SMALL_BREEDS.some((k) => text.includes(k))) return 'small';

    if (text.includes('large') || text.includes('giant')) return 'large';
    if (text.includes('small') || text.includes('mini')) return 'small';

    if (species && species !== 'dog') {
        if (species === 'cat' || species === 'rabbit' || species === 'bird') return 'tiny';
        return 'small';
    }

    return 'medium';
}

/** Age (years) adjustment multiplier. */
function ageFactor(age) {
    if (age === null || age === undefined || Number.isNaN(Number(age))) return 1;
    const years = Number(age);
    if (years < 0.5) return 0.5;   // newborn
    if (years < 1) return 0.6;     // puppy
    if (years <= 1.5) return 0.8;  // junior
    if (years < 8) return 1.0;     // adult
    if (years < 12) return 0.9;    // senior
    return 0.8;                    // geriatric
}

/**
 * Compute the daily feeding amount in grams for a pet from its breed + age.
 * @param {{breed?:string, age?:number|null, species?:string}} pet
 * @returns {number} grams, rounded to the nearest 5, clamped 20..5000
 */
function computeFeedingGrams(pet) {
    const size = feedingBreedSize(pet && pet.breed, pet && pet.species);
    const base = BASE_GRAMS[size] || BASE_GRAMS.medium;
    const grams = base * ageFactor(pet && pet.age);

    const rounded = Math.round(grams / 5) * 5;
    return Math.min(5000, Math.max(20, rounded));
}

module.exports = {
    computeFeedingGrams,
    feedingBreedSize,
    ageFactor,
    BASE_GRAMS
};
