import dotenv from "dotenv";

dotenv.config({ path: "./.env" });

// Import application modules only after loading environment variables
const { app } = await import("./app.js");
const { default: connectDB } = await import("./db/index.js");

const PORT = process.env.PORT || 8000;

// Start HTTP server independently of database connection
app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});

// Connect to MongoDB independently
connectDB().catch((error) => {
    console.error("Application started, but MongoDB is unavailable.");
});