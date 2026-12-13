// Read-only admission checks for one explicit isolated Pages deployment.
// Deployment metadata and D1 identity must also be verified via Cloudflare.
import { createHash } from "node:crypto";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const digest = /^[0-9a-f]{64}$/;
const phases = new Set(["admission", "legacy", "initialize", "maintenance", "corruption", "persistence"]);

export function validateRemoteNativePagesInput({ phase, target, originInput, token, deploymentId, expectedArtifact }) {
    if (
        !phases.has(phase) ||
        !target ||
        !/^latestnews-c5-native-\d{8}(?:-[a-z0-9-]+)?$/.test(target.projectName) ||
        !uuid.test(target.databaseId) ||
        !/^[0-9a-f]{40}$/.test(target.sourceCommit) ||
        typeof target.branch !== "string" ||
        !target.branch.startsWith("test/c5-native-deploy-") ||
        !Array.isArray(target.productionDatabaseIds) ||
        target.productionDatabaseIds.length === 0 ||
        target.productionDatabaseIds.some((id) => !uuid.test(id) || id === target.databaseId) ||
        !digest.test(target.gateSha256) ||
        !digest.test(token) ||
        createHash("sha256").update(token).digest("hex") !== target.gateSha256 ||
        !uuid.test(deploymentId) ||
        (phase !== "admission" && !digest.test(expectedArtifact)) ||
        (expectedArtifact !== undefined && !digest.test(expectedArtifact))
    ) {
        throw new Error("C5 remote admission requires an isolated target, matching private gate, and pinned deployment.");
    }
    const url = new URL(originInput);
    const expectedOrigin = "https://" + deploymentId.slice(0, 8) + "." + target.projectName + ".pages.dev";
    if (url.href !== expectedOrigin + "/") throw new Error("C5 requires the exact verified deployment URL.");
    return expectedOrigin;
}

export function validateRemoteNativePagesProof(proof, target, expectedArtifact) {
    if (
        !proof ||
        proof.scope !== "isolated-native-pages" ||
        proof.projectName !== target.projectName ||
        proof.databaseId !== target.databaseId ||
        proof.sourceCommit !== target.sourceCommit ||
        !digest.test(proof.artifactSha256) ||
        (expectedArtifact !== undefined && proof.artifactSha256 !== expectedArtifact)
    ) {
        throw new Error("C5 deployed application identity does not match the admitted artifact.");
    }
    return proof.artifactSha256;
}
