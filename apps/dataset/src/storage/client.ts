import {
    S3Client,
} from "@aws-sdk/client-s3";
import "dotenv/config";

let cachedClient: S3Client | undefined;

export function getS3Client() {
    if (cachedClient) return cachedClient;

    if (!process.env.S3_ACCESS_KEY_ID) {
        throw new Error("S3_ACCESS_KEY_ID must be set");
    }

    if (!process.env.S3_SECRET_ACCESS_KEY) {
        throw new Error("S3_SECRET_ACCESS_KEY must be set");
    }

    if (!process.env.S3_ENDPOINT) {
        throw new Error("S3_ENDPOINT must be set");
    }

    // Api token is stored in the environment variable
    cachedClient = new S3Client({
        endpoint: process.env.S3_ENDPOINT,
        region: process.env.S3_REGION || "auto",
        credentials: {
            accessKeyId: process.env.S3_ACCESS_KEY_ID,
            secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
        },
    });
    return cachedClient;
}
