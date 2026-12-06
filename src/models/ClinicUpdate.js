const mongoose = require('mongoose');

// A message left by veterinary staff for a pet's owner ("Clinic Update").
const clinicUpdateSchema = new mongoose.Schema(
    {
        // Pet this update concerns.
        petId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Pet',
            required: [true, 'Pet reference is required.'],
            index: true
        },

        // Owner who should see this update.
        ownerUserId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: [true, 'Owner reference is required.'],
            index: true
        },

        // Short message shown on the owner dashboard.
        message: {
            type: String,
            required: [true, 'Message is required.'],
            trim: true,
            minlength: 1,
            maxlength: 1000
        },

        // Veterinary staff member who left the message.
        // // The id belongs to the `VeterinaryUser` collection.
        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            required: [true, 'Creating user is required.']
        }
    },
    {
        timestamps: true,
        versionKey: false
    }
);

// Retrieve an owner's updates, newest first.
clinicUpdateSchema.index({
    ownerUserId: 1,
    createdAt: -1
});

const ClinicUpdate = mongoose.model('ClinicUpdate', clinicUpdateSchema);

module.exports = ClinicUpdate;
