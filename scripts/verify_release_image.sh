#!/usr/bin/env bash
# Run only against the exact registry digest, never an unverified floating tag.
set -euo pipefail
mode=${1:?build or verify}
image=${IMAGE:?}
commit=${RELEASE_COMMIT:?}
tag=${RELEASE_TAG:?}
identity="https://github.com/${GITHUB_REPOSITORY}/.github/workflows/release.yml@refs/tags/${tag}"
issuer=https://token.actions.githubusercontent.com
proof=docker-proof/image.json

resolve() {
  docker buildx imagetools inspect "$1" --format '{{.Manifest.Digest}}'
}

verify_manifest() {
  [[ "$digest" =~ ^sha256:[a-f0-9]{64}$ ]]
  docker buildx imagetools inspect --raw "$image@$digest" |
    jq -e '[.manifests[] | select(.platform.os == "linux") | .platform.architecture] | sort == ["amd64","arm64"]' >/dev/null
}

verify_signature() {
  cosign verify --certificate-identity "$identity" --certificate-oidc-issuer "$issuer" \
    "$image@$digest" >/dev/null
}

smoke() (
  local arch=$1 cid port health i
  docker pull --platform "linux/$arch" "$image@$digest"
  docker run --rm --platform "linux/$arch" --entrypoint node "$image@$digest" -e \
    "const D=require('./output/server/node_modules/better-sqlite3');const d=new D(':memory:');if(d.prepare('SELECT 1 AS ok').get().ok!==1)process.exit(1);d.close()"
  cid=$(docker create --platform "linux/$arch" -e INIT_TABLE=true -e ENABLE_CACHE=true \
    -p 127.0.0.1::4444 "$image@$digest")
  trap 'docker rm -f "$cid" >/dev/null 2>&1 || true' EXIT
  docker start "$cid" >/dev/null
  port=$(docker port "$cid" 4444/tcp)
  for i in $(seq 1 90); do
    if health=$(curl -fsS --max-time 5 "http://$port/api/v1/health/deployment") &&
      jq -e --arg version "${tag#v}" \
        '.data.checks.app.version == $version and .data.checks.app.status == "ok" and .data.checks.cache.status == "ok"' <<<"$health" >/dev/null; then
      break
    fi
    if [[ $i == 90 ]]; then
      docker logs "$cid" >&2
      docker rm -f "$cid" >/dev/null
      return 1
    fi
    sleep 2
  done
  curl -fsS --max-time 15 "http://$port/" >/dev/null
  curl -fsS --max-time 15 "http://$port/api/v1/node" >/dev/null
  curl -fsS --max-time 15 "http://$port/api/v1/openapi.json" >/dev/null
  docker rm -f "$cid" >/dev/null
  trap - EXIT
)

case "$mode" in
  build)
    digest=${IMAGE_DIGEST:?}
    [[ "$GITHUB_REF" == "refs/tags/$tag" ]]
    verify_manifest
    smoke amd64
    smoke arm64
    cosign sign --yes "$image@$digest"
    verify_signature
    # Never overwrite an existing version reference, even if a retry rebuilt it.
    version_ref="$image:${tag#v}"
    if existing=$(resolve "$version_ref" 2>/dev/null); then
      [[ "$existing" == "$digest" ]]
    else
      # A failed inspect can be a network/permission error. Only a confirmed
      # absent tag permits creation; verify via GHCR registry response.
      token=$(curl -fsS --get --data-urlencode "scope=repository:${image#ghcr.io/}:pull" \
        'https://ghcr.io/token' | jq -er .token)
      status=$(curl -sS -o /dev/null -w '%{http_code}' \
        -H "Authorization: Bearer $token" \
        -H 'Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json' \
        "https://ghcr.io/v2/${image#ghcr.io/}/manifests/${tag#v}")
      [[ "$status" == 404 ]]
      docker buildx imagetools create --tag "$version_ref" "$image@$digest"
    fi
    [[ "$(resolve "$version_ref")" == "$digest" ]]
    mkdir -p docker-proof
    jq -n --arg image "$image" --arg digest "$digest" --arg commit "$commit" \
      --arg tag "$tag" --arg identity "$identity" --arg run "$GITHUB_RUN_ID" \
      '{image:$image,digest:$digest,commit:$commit,tag:$tag,identity:$identity,run:$run,platforms:["linux/amd64","linux/arm64"],smoke:"success",signature:"verified"}' > "$proof"
    ;;
  verify)
    jq -e --arg image "$image" --arg commit "$commit" --arg tag "$tag" \
      --arg identity "$identity" --arg run "${SOURCE_RUN_ID:-$GITHUB_RUN_ID}" \
      '.image==$image and .commit==$commit and .tag==$tag and .identity==$identity and .run==$run and .platforms==["linux/amd64","linux/arm64"] and .smoke=="success" and .signature=="verified"' "$proof" >/dev/null
    digest=$(jq -er .digest "$proof")
    verify_manifest
    [[ "$(resolve "$image:${tag#v}")" == "$digest" ]]
    verify_signature
    echo "digest=$digest" >> "$GITHUB_OUTPUT"
    ;;
  *) exit 2 ;;
esac
