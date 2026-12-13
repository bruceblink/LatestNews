import { createHash } from "node:crypto";
import { it, expect, describe } from "vitest";

import {
    validateRemoteNativePagesInput,
    validateRemoteNativePagesProof,
} from "../scripts/performance/c5-native-pages-proof.mjs";

const token = "a".repeat(64);
const target = {
    projectName: "latestnews-c5-native-20261213",
    databaseId: "11111111-1111-4111-8111-111111111111",
    productionDatabaseIds: ["22222222-2222-4222-8222-222222222222"],
    sourceCommit: "b".repeat(40),
    branch: "test/c5-native-deploy-20261213",
    gateSha256: createHash("sha256").update(token).digest("hex"),
};
const artifact = "c".repeat(64);
const deploymentId = "12345678-1234-4234-8234-123456789abc";
const originInput = "https://12345678." + target.projectName + ".pages.dev";
const input = { phase: "maintenance", target, token, originInput, deploymentId, expectedArtifact: artifact };
const proof = { ...target, scope: "isolated-native-pages", artifactSha256: artifact };

describe("C5 remote Pages proof admission", () => {
    it("pins the deployment and requires an explicit artifact for every post-admission phase", () => {
        expect(validateRemoteNativePagesInput(input)).toBe(originInput);
        expect(() => validateRemoteNativePagesInput({ ...input, expectedArtifact: undefined })).toThrow();
        expect(validateRemoteNativePagesInput({ ...input, phase: "admission", expectedArtifact: undefined })).toBe(
            originInput
        );
    });
    it("rejects aliases, other deployment IDs, redirects encoded in the URL, and other schemes", () => {
        for (const origin of [
            "https://" + target.projectName + ".pages.dev",
            originInput.replace("12345678", "87654321"),
            originInput + "/?url=https://evil.invalid",
            originInput.replace("https:", "http:"),
        ]) {
            expect(() => validateRemoteNativePagesInput({ ...input, originInput: origin })).toThrow();
        }
    });
    it("rejects a wrong private gate, production DB or non-isolated deployment", () => {
        expect(() => validateRemoteNativePagesInput({ ...input, token: "d".repeat(64) })).toThrow();
        expect(() =>
            validateRemoteNativePagesInput({
                ...input,
                target: { ...target, productionDatabaseIds: [target.databaseId] },
            })
        ).toThrow();
        expect(() => validateRemoteNativePagesInput({ ...input, target: { ...target, branch: "main" } })).toThrow();
    });
    it("fails closed when the proof reports a different source, binding or artifact", () => {
        expect(validateRemoteNativePagesProof(proof, target, artifact)).toBe(artifact);
        expect(() =>
            validateRemoteNativePagesProof({ ...proof, artifactSha256: "d".repeat(64) }, target, artifact)
        ).toThrow();
        expect(() =>
            validateRemoteNativePagesProof({ ...proof, sourceCommit: "d".repeat(40) }, target, artifact)
        ).toThrow();
        expect(() =>
            validateRemoteNativePagesProof({ ...proof, databaseId: target.productionDatabaseIds[0] }, target, artifact)
        ).toThrow();
    });
});
