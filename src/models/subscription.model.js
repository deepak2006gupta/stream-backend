import mongoose, { Schema } from 'mongoose';

const subscriptionSchema = new Schema({
    subscriberId:{
        type: mongoose.Schema.Types.ObjectId, //user who is subscriber
        ref: "User",
        required: true,
    },
    channelId:{
        type: mongoose.Schema.Types.ObjectId, //user who is channel owner
        ref: "User",
        required: true,
    },
},{timestamps: true});

// Prevent the same user from subscribing to a channel more than once.
subscriptionSchema.index({ subscriberId: 1, channelId: 1 }, { unique: true });

export const Subscription = mongoose.model("Subscription", subscriptionSchema);
