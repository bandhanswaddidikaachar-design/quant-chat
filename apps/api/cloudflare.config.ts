import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
	worker: {
		name: "quantchat-api",
		compatibilityDate: "2026-08-01",
		compatibilityFlags: [
			"nodejs_compat",
		],
		entrypoint: "src/index.ts",
		workersDev: true,
		previewUrls: false,
		observability: {
			enabled: true,
			logs: {
				invocationLogs: false,
			},
		},
		env: {
			DB: bindings.d1({
				name: "quantchat",
				id: "9a2eb167-07cd-48eb-b95f-c76372c1f90e",
			}),
			MEDIA: bindings.r2({
				name: "quantchat-media",
			}),
			USERS: bindings.durableObject({
				/**
				 * cf migrate: `USERS` binds to `UserDO`, which this Worker exports. Use `exports.UserDO` from `cloudflare:workers` (or `ctx.exports.UserDO`) instead: it's typed, and in a Preview it stays inside the Preview. Then remove `USERS` from `worker.env`.
				 * @see https://developers.cloudflare.com/workers/runtime-apis/context/#exports
				 */
				worker: "quantchat-api",
				exportName: "UserDO",
			}),
			ROOMS: bindings.durableObject({
				/**
				 * cf migrate: `ROOMS` binds to `RoomDO`, which this Worker exports. Use `exports.RoomDO` from `cloudflare:workers` (or `ctx.exports.RoomDO`) instead: it's typed, and in a Preview it stays inside the Preview. Then remove `ROOMS` from `worker.env`.
				 * @see https://developers.cloudflare.com/workers/runtime-apis/context/#exports
				 */
				worker: "quantchat-api",
				exportName: "RoomDO",
			}),
			GUARD: bindings.durableObject({
				/**
				 * cf migrate: `GUARD` binds to `GuardDO`, which this Worker exports. Use `exports.GuardDO` from `cloudflare:workers` (or `ctx.exports.GuardDO`) instead: it's typed, and in a Preview it stays inside the Preview. Then remove `GUARD` from `worker.env`.
				 * @see https://developers.cloudflare.com/workers/runtime-apis/context/#exports
				 */
				worker: "quantchat-api",
				exportName: "GuardDO",
			}),
		},
		exports: {
			UserDO: exports.durableObject({
				storage: "sqlite",
			}),
			RoomDO: exports.durableObject({
				storage: "sqlite",
			}),
			GuardDO: exports.durableObject({
				storage: "sqlite",
			}),
		},
	},
});
