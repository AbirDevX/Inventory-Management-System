const express = require("express");
const dotEnv = require("@dotenvx/dotenvx");
const { join } = require("path");
dotEnv.config();

const cors = require("cors");
const morgan = require('morgan');

const defaultErrorHandler = require("./src/middleware/common/customErrorHandlingMiddleware");
const { requestLogger } = require('./src/utility/logger/logger.utility.js');
const sequelize = require("./src/config/db.js");
const { connectMongoDB } = require("./src/config/mongoose.config.js");
const v1MainLoadRouter = require("./src/router/v1Load.route.js");
const setupSwaggerDocs = require("./src/swagger/docs.js");
const { healthCheck } = require("./src/controller/health.controller.js");

const app = express();

const port = process.env.PORT || 8080;

// CORS configuration
app.use(cors({
    origin: process.env.CLIENT_SERVER_URL || "*",
    credentials: true
}));
app.use(morgan("dev"));
app.use(requestLogger);
app.use(express.urlencoded({ limit: "100mb", extended: false }));
app.use(express.json({ limit: "100mb" }));
app.use(express.static(join(__dirname, "/public/")));

// Swagger init
setupSwaggerDocs(app);

// Database connections
const initializeDatabases = async () => {
    try {
        // MySQL connection (legacy - optional)
        try {
            await sequelize.authenticate();
            console.warn("MySQL connected successfully.");
        } catch (mysqlError) {
            console.warn("MySQL connection skipped (not required for new features):", mysqlError.message);
        }

        // MongoDB connection (required for new features)
        await connectMongoDB();

    } catch (error) {
        console.error("Database initialization failed:", error.message);
        process.exit(1);
    }
};

// ROUTES
app.use("/health", healthCheck);
app.use("/api/v1", v1MainLoadRouter);

// Custom Error-Handler Middleware's
app.use(defaultErrorHandler.notFoundHandler);
app.use(defaultErrorHandler.customErrorHandlingMiddleware);

// Initialize databases and start server
initializeDatabases().then(() => {
    app.listen(port, () => {
        console.log(`Server Is Running On http://localhost:${port}`);
        console.log(`API Documentation: http://localhost:${port}/api-docs`);
    });
}).catch(err => {
    console.error("Failed to start server:", err);
    process.exit(1);
});

// Graceful shutdown
process.on('SIGINT', async () => {
    console.log('Shutting down gracefully...');
    const { disconnectMongoDB } = require("./src/config/mongoose.config.js");
    await disconnectMongoDB();
    process.exit(0);
});

module.exports = app;
