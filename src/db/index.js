import mongoose from "mongoose";

const connectDB = async () => {
    try {
        const connectionInstance = await mongoose.connect(
            process.env.MONGODB_URI
        );

        console.log(
            `MONGO DB CONNECTION SUCCESSFUL: ${connectionInstance.connection.host}`
        );

        return connectionInstance;
    } catch (error) {
        console.error("MONGO DB CONNECTION FAILED:", error);
        throw error;
    }
};

export default connectDB;