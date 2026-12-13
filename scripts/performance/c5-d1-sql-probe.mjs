// Direct D1 REST SQL compatibility probe. This deliberately does NOT claim
// native Pages binding coverage. Only an empty, dedicated test database is
// accepted. No production credentials or identifiers are stored here.
export async function runC5D1SqlProbe({ request, accountId, databaseId, databaseName, productionDatabaseIds }) {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (
        !/^[0-9a-f]{32}$/i.test(accountId) ||
        !uuid.test(databaseId) ||
        !/^latestnews-c5-validation-[0-9]{8}(?:-[a-z0-9-]+)?$/.test(databaseName) ||
        !Array.isArray(productionDatabaseIds) ||
        !productionDatabaseIds.length ||
        productionDatabaseIds.some((id) => !uuid.test(id) || id.toLowerCase() === databaseId.toLowerCase())
    ) {
        throw new Error("C5 D1 SQL probe: dedicated target identity required");
    }
    const base = `/accounts/${accountId}/d1/database`;
    const list = await request({ method: "GET", path: base, query: { name: databaseName } });
    if (
        !list.success ||
        list.result.length !== 1 ||
        list.result[0].uuid !== databaseId ||
        list.result[0].name !== databaseName
    ) {
        throw new Error("C5 D1 SQL probe: target identity mismatch");
    }
    return runSqlProbe(async (body) => {
        const response = await request({ method: "POST", path: base + "/" + databaseId + "/query", body });
        if (!response.success) throw new Error("C5 D1 SQL probe: query failed");
        return response.result;
    });
}

async function runSqlProbe(request) {
    const totals = { requests: 0, statements: 0, rowsRead: 0, rowsWritten: 0, sqlDurationMs: 0, maxSizeBytes: 0 };
    const checks = [];
    const assert = (condition, label) => {
        if (!condition) throw new Error("C5 D1 SQL probe: " + label);
    };
    const run = async (sqlOrBatch, params = []) => {
        const body = typeof sqlOrBatch === "string" ? { sql: sqlOrBatch, params } : { batch: sqlOrBatch };
        totals.requests += 1;
        const result = await request(body);
        const expected = typeof sqlOrBatch === "string" ? 1 : sqlOrBatch.length;
        assert(result.length === expected && result.every((entry) => entry.success), "D1 result shape");
        for (const { meta = {} } of result) {
            totals.statements += 1;
            totals.rowsRead += meta.rows_read ?? 0;
            totals.rowsWritten += meta.rows_written ?? 0;
            totals.sqlDurationMs += meta.timings?.sql_duration_ms ?? meta.duration ?? 0;
            totals.maxSizeBytes = Math.max(totals.maxSizeBytes, meta.size_after ?? 0);
        }
        return result;
    };
    const first = async (sql, params = []) => (await run(sql, params))[0].results[0];
    const count = async (table) => Number((await first("SELECT COUNT(*) AS n FROM " + table)).n);
    const stmt = (sql, params = []) => ({ sql, params });
    const mark = (name, evidence) => checks.push({ name, evidence });
    const start = Date.now();

    // No destructive reset or reuse of an existing application database.
    assert(
        Number(
            (
                await first(
                    "SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('articles','article_sources','cache','article_ingest_pending','article_fts_repair','article_search','article_maintenance_lease')"
                )
            ).n
        ) === 0,
        "database is not a fresh fixture"
    );
    const articles = `CREATE TABLE IF NOT EXISTS articles (
        article_key TEXT PRIMARY KEY, canonical_url TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL, published_at, content_fingerprint TEXT NOT NULL,
        event_id TEXT, payload TEXT NOT NULL, first_seen_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL)`;
    const mapping =
        "(article_key TEXT NOT NULL,source_id TEXT NOT NULL,raw_item_id TEXT NOT NULL,first_seen_at INTEGER NOT NULL,last_seen_at INTEGER NOT NULL,PRIMARY KEY(article_key,source_id))";
    const oldMapping = mapping.slice(0, -1) + ",UNIQUE(source_id,raw_item_id))";
    const now = 1797033600000;
    const item = (key) => ({
        id: "reused-id",
        title: "C5Fixture " + key,
        url: "https://example.test/c5/" + key,
        pubDate: now,
    });
    const article = (key) =>
        stmt("INSERT INTO articles VALUES(?,?,?,?,?,?,?,?,?)", [
            key,
            item(key).url,
            item(key).title,
            now,
            "fixture",
            null,
            JSON.stringify(item(key)),
            now,
            now,
        ]);
    const mapped = (key) =>
        stmt("INSERT INTO article_sources VALUES(?,?,?,?,?)", [key, "weibo", "reused-id", now, now]);

    await run([stmt(articles), stmt("CREATE TABLE article_sources " + oldMapping), article("a"), mapped("a")]);
    // Same legacy identity-table replacement sequence as migrateArticleIdentity.
    await run([
        stmt("CREATE TABLE article_sources_n4l1 " + mapping),
        stmt(
            "INSERT INTO article_sources_n4l1 SELECT article_key, source_id, raw_item_id, first_seen_at, last_seen_at FROM article_sources"
        ),
        stmt("DROP TABLE article_sources"),
        stmt("ALTER TABLE article_sources_n4l1 RENAME TO article_sources"),
        stmt("CREATE INDEX IF NOT EXISTS idx_article_sources_source ON article_sources (source_id, last_seen_at DESC)"),
    ]);
    await run([article("b"), mapped("b")]);
    assert(
        (await count("articles")) === 2 && (await count("article_sources")) === 2,
        "legacy raw ID reuse and mapping retention"
    );
    assert(
        (await first("SELECT raw_item_id FROM article_sources WHERE article_key='a'")).raw_item_id === "reused-id",
        "legacy mapping retained"
    );
    mark("legacy_identity_migration_sql", { articles: 2, mappings: 2 });

    await run([
        stmt("CREATE TABLE cache(id TEXT PRIMARY KEY,updated INTEGER,data TEXT)"),
        stmt(
            "CREATE TABLE article_ingest_pending(id TEXT PRIMARY KEY,source_id TEXT NOT NULL,payload TEXT NOT NULL,observed_at INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0)"
        ),
        stmt(
            "CREATE TABLE article_ingest_checkpoint(source_id TEXT PRIMARY KEY,payload TEXT NOT NULL,observed_at INTEGER NOT NULL)"
        ),
        stmt("CREATE TABLE article_fts_pending(article_key TEXT PRIMARY KEY)"),
        stmt(
            "CREATE TABLE article_fts_repair(id INTEGER PRIMARY KEY CHECK(id=1),phase TEXT NOT NULL,cursor TEXT NOT NULL,generation TEXT NOT NULL)"
        ),
        stmt("INSERT OR IGNORE INTO article_fts_repair VALUES(1,'ready','','')"),
        stmt(
            "CREATE TABLE article_maintenance_lease(id INTEGER PRIMARY KEY CHECK(id=1),owner TEXT NOT NULL,expires_at INTEGER NOT NULL)"
        ),
        stmt("CREATE VIRTUAL TABLE article_search USING fts5(article_key UNINDEXED,title,canonical_url UNINDEXED)"),
        stmt("INSERT INTO article_search SELECT article_key,title,canonical_url FROM articles"),
    ]);
    // Four separate D1 REST requests; only synthetic isolated fixtures.
    await Promise.all(
        Array.from({ length: 4 }, (_, i) => {
            const source = "fixture-" + i;
            const payload = JSON.stringify([item("journal-" + i)]);
            return run([
                stmt(
                    "INSERT INTO cache VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET updated=excluded.updated,data=excluded.data",
                    [source, now, payload]
                ),
                stmt("INSERT INTO article_ingest_pending(id,source_id,payload,observed_at) VALUES(?,?,?,?)", [
                    "pending-" + i,
                    source,
                    payload,
                    now,
                ]),
            ]);
        })
    );
    assert(
        (await count("cache")) === 4 && (await count("article_ingest_pending")) === 4,
        "concurrent cache and journal batches"
    );
    mark("concurrent_cache_journal_sql", { concurrentRequests: 4, cache: 4, pending: 4 });

    await run([stmt("INSERT INTO article_maintenance_lease VALUES(1,?,?)", ["current-owner", now + 60000])]);
    let rejected = false;
    try {
        await run([
            // Put an observable write before the fence so failure must roll it back.
            stmt("INSERT INTO cache VALUES(?,?,?)", ["must-rollback", now, "[]"]),
            stmt(
                `INSERT INTO article_maintenance_lease(id,owner,expires_at)
                SELECT 0,'',0 WHERE NOT EXISTS(SELECT 1 FROM article_maintenance_lease
                WHERE id=1 AND owner=? AND expires_at>?)`,
                ["stale-owner", now]
            ),
        ]);
    } catch (error) {
        rejected = /CHECK constraint failed|SQLITE_CONSTRAINT_CHECK/i.test(String(error));
    }
    assert(
        rejected && (await count("cache")) === 4 && !(await first("SELECT id FROM cache WHERE id='must-rollback'")),
        "stale lease atomic rollback"
    );
    mark("stale_lease_batch_rollback", { rejected: true, cache: 4 });

    // SQL-level convergence; application maintenance scheduling is separately
    // tested against the actual local Pages artifact.
    const pending = (await run("SELECT id,source_id,payload,observed_at FROM article_ingest_pending ORDER BY id"))[0]
        .results;
    for (const entry of pending) {
        await run([
            stmt("INSERT INTO article_ingest_checkpoint VALUES(?,?,?)", [
                entry.source_id,
                entry.payload,
                entry.observed_at,
            ]),
            stmt("DELETE FROM article_ingest_pending WHERE id=?", [entry.id]),
        ]);
    }
    assert(
        (await count("article_ingest_pending")) === 0 && (await count("article_ingest_checkpoint")) === 4,
        "journal checkpoint convergence"
    );
    mark("journal_checkpoint_sql", { pending: 0, checkpoints: 4 });

    await run([
        stmt("DELETE FROM article_search WHERE article_key='b'"),
        stmt("INSERT INTO article_fts_pending VALUES('b')"),
    ]);
    const audit = async () =>
        Number(
            (
                await first(`SELECT (EXISTS(
        SELECT 1 FROM articles a LEFT JOIN (
            SELECT article_key, COUNT(*) AS copies, MIN(title) AS title, MIN(canonical_url) AS canonical_url
            FROM article_search GROUP BY article_key
        ) s ON a.article_key=s.article_key
        WHERE s.copies IS NULL OR s.copies<>1 OR s.title IS NOT a.title OR s.canonical_url IS NOT a.canonical_url
    ) OR EXISTS(
        SELECT 1 FROM article_search s LEFT JOIN articles a ON s.article_key=a.article_key WHERE a.article_key IS NULL
    )) AS inconsistent`)
            ).inconsistent
        );
    assert((await audit()) === 1, "missing FTS row detected");
    await run([
        stmt("INSERT INTO article_search SELECT article_key,title,canonical_url FROM articles WHERE article_key='b'"),
        stmt("DELETE FROM article_fts_pending WHERE article_key='b'"),
    ]);
    assert(
        (await audit()) === 0 && (await count("article_fts_pending")) === 0 && (await count("article_search")) === 2,
        "FTS repair"
    );
    const matches = (
        await run("SELECT article_key FROM article_search WHERE article_search MATCH ? ORDER BY article_key", [
            "C5Fixture",
        ])
    )[0].results;
    assert(matches.map((x) => x.article_key).join(",") === "a,b", "FTS query after repair");
    mark("fts_inconsistency_repair_sql", { detected: true, remaining: 0, matches: 2 });
    return { result: "passed", scope: "remote D1 REST SQL only", checks, totals, durationMs: Date.now() - start };
}
