const mongoose = require("mongoose");
const { MONGODB_CONNECT_URL } = process.env;

const connectMongoDB = async () => {
    try {
        await mongoose.connect(MONGODB_CONNECT_URL);
        console.log("MongoDB connected successfully.");
    } catch (error) {
        console.error("MongoDB connection failed:", error.message);
        process.exit(1);
    }
};

const disconnectMongoDB = async () => {
    try {
        await mongoose.disconnect();
        console.log("MongoDB disconnected successfully.");
    } catch (error) {
        console.error("MongoDB disconnection failed:", error.message);
        process.exit(1);
    }
};

module.exports = { connectMongoDB, disconnectMongoDB };