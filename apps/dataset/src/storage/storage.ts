import {
    GetObjectCommand,
    type GetObjectCommandInput,
    PutBucketCorsCommand,
    PutObjectCommand,
    type PutObjectCommandInput,
} from "@aws-sdk/client-s3";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getS3Client } from "./client";
import {
    DATASET_VERSION,
    type Dataset,
} from "@shakedown/core/src/models/dataset/Dataset";
import { validateDatasetPayload } from "@shakedown/core/src/dataset/dataset-loader";
import { bytesToHumanReadable } from "../utils";

export const MIN_VALID_CHAMPIONS = 120;

export function assertValidDatasetForPublish(
    dataset: Dataset,
    name: string,
    minChampions = MIN_VALID_CHAMPIONS,
) {
    const raw = dataset as unknown as Partial<Dataset> | undefined;
    if (!validateDatasetPayload(dataset, minChampions)) {
        const count = raw?.championData
            ? Object.keys(raw.championData).length
            : 0;
        throw new Error(
            `Dataset sanity check failed for "${name}": version="${raw?.version ?? ""}", date="${raw?.date ?? ""}", champions=${count} (expected >= ${minChampions})`,
        );
    }
}

export async function getDataset({ name }: { name: string }) {
    const params = {
        Bucket: process.env.S3_BUCKET || "shakedown",
        Key: `datasets/v${DATASET_VERSION}/${name}.json`,
    } satisfies GetObjectCommandInput;
    const command = new GetObjectCommand(params);
    const response = await getS3Client().send(command);
    const body = await response.Body?.transformToString()!;
    return JSON.parse(body) as Dataset;
}

export async function storeJsonArtifact({
    filename,
    serializedBody,
    outputDir,
    label,
}: {
    filename: string;
    serializedBody: string;
    outputDir?: string;
    label?: string;
}) {
    const byteLength = Buffer.byteLength(serializedBody, "utf8");
    const displayLabel = label ?? filename;

    if (outputDir) {
        const versionDir = join(outputDir, `v${DATASET_VERSION}`);
        mkdirSync(versionDir, { recursive: true });
        const filePath = join(versionDir, filename);
        writeFileSync(filePath, serializedBody, "utf8");
        if (!existsSync(filePath) || statSync(filePath).size === 0) {
            throw new Error(
                `Failed to write ${displayLabel} file at ${filePath}`,
            );
        }
        console.log(
            `Wrote ${displayLabel} ${filePath} of size ${bytesToHumanReadable(byteLength)}`,
        );
        return filePath;
    }

    const params = {
        Bucket: process.env.S3_BUCKET || "shakedown",
        Key: `datasets/v${DATASET_VERSION}/${filename}`,
        Body: serializedBody,
        ContentType: "application/json",
    } satisfies PutObjectCommandInput;
    await getS3Client().send(new PutObjectCommand(params));

    console.log(
        `Stored ${displayLabel} ${params.Bucket}/${params.Key} of size ${bytesToHumanReadable(byteLength)}`,
    );
    return undefined;
}

export async function storeDataset(
    dataset: Dataset,
    {
        name,
        outputDir,
        minChampions = MIN_VALID_CHAMPIONS,
    }: { name: string; outputDir?: string; minChampions?: number },
) {
    assertValidDatasetForPublish(dataset, name, minChampions);

    const serializedBody = JSON.stringify(dataset);
    const byteLength = Buffer.byteLength(serializedBody, "utf8");

    if (outputDir) {
        const versionDir = join(outputDir, `v${DATASET_VERSION}`);
        mkdirSync(versionDir, { recursive: true });
        const filePath = join(versionDir, `${name}.json`);
        writeFileSync(filePath, serializedBody, "utf8");
        if (!existsSync(filePath) || statSync(filePath).size === 0) {
            throw new Error(`Failed to write dataset file at ${filePath}`);
        }
        console.log(
            `Wrote dataset ${filePath} of size ${bytesToHumanReadable(byteLength)}`,
        );
        return filePath;
    }

    const params = {
        Bucket: process.env.S3_BUCKET || "shakedown",
        Key: `datasets/v${DATASET_VERSION}/${name}.json`,
        Body: serializedBody,
        ContentType: "application/json",
    } satisfies PutObjectCommandInput;
    const command = new PutObjectCommand(params);
    await getS3Client().send(command);

    console.log(
        `Stored dataset ${params.Bucket}/${
            params.Key
        } of size ${bytesToHumanReadable(byteLength)}`,
    );

    const corsCommand = new PutBucketCorsCommand({
        Bucket: process.env.S3_BUCKET || "shakedown",
        CORSConfiguration: {
            CORSRules: [
                {
                    AllowedHeaders: ["*"],
                    AllowedMethods: ["GET"],
                    AllowedOrigins: ["*"],
                    MaxAgeSeconds: 3000,
                },
            ],
        },
    });

    await getS3Client().send(corsCommand);
}
