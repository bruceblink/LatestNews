import { z } from "zod";

const sha = z.string().regex(/^[a-f0-9]{40}$/);
const project = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);
const deploymentId = z.string().regex(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
const repository = z.string().regex(/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/);

export const sourceQualityDeploymentSchema = z
    .object({
        id: deploymentId,
        projectName: project,
        origin: z.string(),
        repository,
        sourceCommit: sha,
        deployedAt: z.number().int().nonnegative().max(8_640_000_000_000_000),
    })
    .refine((value) => isPinnedOrigin(value.id, value.origin));

export type SourceQualityDeployment = z.infer<typeof sourceQualityDeploymentSchema>;

const proofSchema = z.object({
    success: z.literal(true),
    result: z.object({
        id: deploymentId,
        short_id: z.string().regex(/^[a-f0-9]{8}$/),
        project_name: project,
        url: z.string(),
        is_skipped: z.literal(false),
        latest_stage: z.object({
            name: z.literal("deploy"),
            status: z.literal("success"),
            ended_on: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/),
        }),
        deployment_trigger: z.object({
            type: z.literal("github:push"),
            metadata: z.object({ commit_hash: sha, commit_dirty: z.literal(false) }),
        }),
        source: z.object({
            type: z.literal("github"),
            config: z.object({ owner: z.string(), repo_name: z.string() }),
        }),
    }),
});

/** Validate a sanitized, operator-obtained Cloudflare Get Deployment API receipt.
 * This is structural admission, not cryptographic authentication of a local file.
 * Only the immutable deployment URL is accepted, never a branch/custom-domain alias.
 */
export function parseSourceQualityDeploymentProof(value: unknown): SourceQualityDeployment {
    const parsed = proofSchema.safeParse(value);
    if (!parsed.success) throw new Error("Invalid successful clean GitHub Pages deployment proof.");
    const result = parsed.data.result;
    const origin = result.url.endsWith("/") ? result.url.slice(0, -1) : result.url;
    const deployedAt = Date.parse(result.latest_stage.ended_on);
    if (result.short_id !== result.id.slice(0, 8) || !isPinnedOrigin(result.id, origin)) {
        throw new Error("Deployment proof does not identify its exact Pages deployment URL.");
    }
    const deployment = sourceQualityDeploymentSchema.safeParse({
        id: result.id,
        projectName: result.project_name,
        origin,
        repository: result.source.config.owner + "/" + result.source.config.repo_name,
        sourceCommit: result.deployment_trigger.metadata.commit_hash,
        deployedAt,
    });
    if (!deployment.success) throw new Error("Invalid deployment identity.");
    return deployment.data;
}

function isPinnedOrigin(id: string, origin: string) {
    // Pages may assign a project subdomain suffix (e.g. project-abc.pages.dev).
    // Use the authenticated API receipt's URL, never reconstruct it from project_name.
    return (
        /^https:\/\/[a-f0-9]{8}\.[a-z0-9][a-z0-9-]*\.pages\.dev$/.test(origin) &&
        origin.startsWith("https://" + id.slice(0, 8) + ".")
    );
}

export function matchesSourceQualityDeployment(
    left: SourceQualityDeployment | undefined,
    right: SourceQualityDeployment
) {
    return (
        left !== undefined &&
        left.id === right.id &&
        left.projectName === right.projectName &&
        left.origin === right.origin &&
        left.repository === right.repository &&
        left.sourceCommit === right.sourceCommit &&
        left.deployedAt === right.deployedAt
    );
}
