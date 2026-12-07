module.exports=[(()=>{"use strict";return["[project]/src/app/api/maintenance/route.ts [app-route] (ecmascript)",((__turbopack_context__) => {


__turbopack_context__.s([
    "POST",
    ()=>POST
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$next$2f$server$2e$js__$5b$app$2d$route$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/next/server.js [app-route] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$supabase$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/lib/supabase.ts [app-route] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$date$2d$utils$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/lib/date-utils.ts [app-route] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$auth$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/lib/auth.ts [app-route] (ecmascript)");
;
;
;
;
const MAINTENANCE_TASKS = [
    {
        description: "Wordpress Core File upgrade to latest version",
        durationMins: 45
    },
    {
        description: "Plugins upgraded to latest version and checked the compatibility issues",
        durationMins: 45
    }
];
function getLastFridayOfMonth(refDate) {
    const year = refDate.getFullYear();
    const month = refDate.getMonth();
    const lastDay = new Date(year, month + 1, 0);
    const diff = (lastDay.getDay() - 5 + 7) % 7;
    lastDay.setDate(lastDay.getDate() - diff);
    lastDay.setHours(12, 0, 0, 0);
    return lastDay;
}
async function POST() {
    try {
        if (!await (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$auth$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__["isAdminRequest"])()) {
            return __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$next$2f$server$2e$js__$5b$app$2d$route$5d$__$28$ecmascript$29$__["NextResponse"].json({
                error: "Admin login required"
            }, {
                status: 401
            });
        }
        const supabase = (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$supabase$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__["getSupabaseServer"])();
        const now = new Date();
        const { data: allClients, error: cErr } = await supabase.from("clients").select("id, amc_start_date, amc_end_date");
        if (cErr) throw cErr;
        const validClients = allClients || [];
        const { data: existingMaint, error: eErr } = await supabase.from("tasks").select("client_id, month_key, description").eq("source", "AUTO_MAINTENANCE");
        if (eErr) throw eErr;
        const existingSet = new Set();
        for (const t of existingMaint || []){
            existingSet.add(`${t.client_id}|${t.month_key}|${t.description}`);
        }
        const toInsert = [];
        for (const client of validClients){
            const startDate = client.amc_start_date ? new Date(client.amc_start_date) : new Date(now.getFullYear(), now.getMonth() - 2, 1);
            const endDate = client.amc_end_date ? new Date(client.amc_end_date) : now;
            let cursor = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
            const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
            while(cursor <= currentMonthStart){
                const lastFriday = getLastFridayOfMonth(cursor);
                // Only add if the last Friday has ALREADY arrived/passed and is within the client's AMC period
                if (lastFriday <= now && lastFriday >= startDate && lastFriday <= endDate) {
                    const monthKey = (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$date$2d$utils$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__["getMonthKey"])(lastFriday);
                    for (const mTask of MAINTENANCE_TASKS){
                        const key = `${client.id}|${monthKey}|${mTask.description}`;
                        if (!existingSet.has(key)) {
                            toInsert.push({
                                client_id: client.id,
                                date: lastFriday.toISOString(),
                                description: mTask.description,
                                duration_mins: mTask.durationMins,
                                source: "AUTO_MAINTENANCE",
                                month_key: monthKey
                            });
                            existingSet.add(key);
                        }
                    }
                }
                cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
            }
        }
        for(let i = 0; i < toInsert.length; i += 200){
            const { error: iErr } = await supabase.from("tasks").insert(toInsert.slice(i, i + 200));
            if (iErr) throw iErr;
        }
        await supabase.from("app_settings").upsert({
            id: "default",
            last_maintenance_at: now.toISOString(),
            updated_at: now.toISOString()
        }, {
            onConflict: "id"
        });
        return __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$next$2f$server$2e$js__$5b$app$2d$route$5d$__$28$ecmascript$29$__["NextResponse"].json({
            addedCount: toInsert.length,
            clientCount: validClients.length,
            message: toInsert.length > 0 ? `Added ${toInsert.length} past-due maintenance tasks across ${validClients.length} active clients.` : "All past-due monthly maintenance tasks are already up to date."
        });
    } catch (error) {
        console.error("POST /api/maintenance error:", error);
        return __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$next$2f$server$2e$js__$5b$app$2d$route$5d$__$28$ecmascript$29$__["NextResponse"].json({
            error: "Failed to run monthly maintenance"
        }, {
            status: 500
        });
    }
}
}),"[project]/src/lib/auth.ts [app-route] (ecmascript)",((__turbopack_context__) => {


__turbopack_context__.s([
    "ADMIN_COOKIE_NAME",
    ()=>ADMIN_COOKIE_NAME,
    "isAdminRequest",
    ()=>isAdminRequest,
    "signAdminToken",
    ()=>signAdminToken,
    "verifyAdminToken",
    ()=>verifyAdminToken
]);
var __TURBOPACK__imported__module__$5b$externals$5d2f$node$3a$crypto__$5b$external$5d$__$28$node$3a$crypto$2c$__cjs$29$__ = __turbopack_context__.i("[externals]/node:crypto [external] (node:crypto, cjs)");
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$next$2f$headers$2e$js__$5b$app$2d$route$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/next/headers.js [app-route] (ecmascript)");
;
;
const ADMIN_COOKIE_NAME = "amc_admin_session";
function getSecret() {
    return process.env.AUTH_SECRET || process.env.GMAIL_APP_PASSWORD || "amc-vista-secret-key";
}
function signAdminToken(email) {
    const payload = `${email}|${Date.now()}`;
    const sig = __TURBOPACK__imported__module__$5b$externals$5d2f$node$3a$crypto__$5b$external$5d$__$28$node$3a$crypto$2c$__cjs$29$__["default"].createHmac("sha256", getSecret()).update(payload).digest("hex");
    return `${payload}|${sig}`;
}
function verifyAdminToken(token) {
    if (!token) return false;
    const parts = token.split("|");
    if (parts.length !== 3) return false;
    const [email, ts, sig] = parts;
    const expected = __TURBOPACK__imported__module__$5b$externals$5d2f$node$3a$crypto__$5b$external$5d$__$28$node$3a$crypto$2c$__cjs$29$__["default"].createHmac("sha256", getSecret()).update(`${email}|${ts}`).digest("hex");
    return __TURBOPACK__imported__module__$5b$externals$5d2f$node$3a$crypto__$5b$external$5d$__$28$node$3a$crypto$2c$__cjs$29$__["default"].timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
async function isAdminRequest() {
    const cookieStore = await (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$next$2f$headers$2e$js__$5b$app$2d$route$5d$__$28$ecmascript$29$__["cookies"])();
    const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
    return verifyAdminToken(token);
}
}),"[project]/src/lib/date-utils.ts [app-route] (ecmascript)",((__turbopack_context__) => {


__turbopack_context__.s([
    "formatDateShort",
    ()=>formatDateShort,
    "formatMinutesToHours",
    ()=>formatMinutesToHours,
    "getMonthKey",
    ()=>getMonthKey,
    "isLastFridayOfMonth",
    ()=>isLastFridayOfMonth
]);
function isLastFridayOfMonth(date = new Date()) {
    // Friday is day 5 (0 = Sunday, 5 = Friday)
    if (date.getDay() !== 5) return false;
    const nextWeek = new Date(date);
    nextWeek.setDate(date.getDate() + 7);
    return nextWeek.getMonth() !== date.getMonth();
}
function getMonthKey(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    return `${year}-${month}`;
}
function formatMinutesToHours(mins) {
    const hours = mins / 60;
    return hours.toFixed(2).replace(/\.00$/, "");
}
function formatDateShort(date) {
    const d = typeof date === "string" ? new Date(date) : date;
    if (Number.isNaN(d.getTime())) return "-";
    return d.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });
}
}),"[project]/src/lib/supabase.ts [app-route] (ecmascript)",((__turbopack_context__) => {


__turbopack_context__.s([
    "getSupabaseServer",
    ()=>getSupabaseServer
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f40$supabase$2f$supabase$2d$js$2f$dist$2f$index$2e$mjs__$5b$app$2d$route$5d$__$28$ecmascript$29$__$3c$locals$3e$__ = __turbopack_context__.i("[project]/node_modules/@supabase/supabase-js/dist/index.mjs [app-route] (ecmascript) <locals>");
;
function getSupabaseServer() {
    const url = ("TURBOPACK compile-time value", "https://axjbukvheoavajdmqedi.supabase.co");
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ("TURBOPACK compile-time value", "sb_publishable_RfPaFbLwyMXJr6ZQeJRpkg_Nysx9efu");
    if ("TURBOPACK compile-time falsy", 0) //TURBOPACK unreachable
    ;
    return (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f40$supabase$2f$supabase$2d$js$2f$dist$2f$index$2e$mjs__$5b$app$2d$route$5d$__$28$ecmascript$29$__$3c$locals$3e$__["createClient"])(url, key, {
        auth: {
            persistSession: false
        }
    });
}
})]})(),"[externals]/crypto [external] (crypto, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("crypto", () => require("crypto"));

module.exports = mod;
}),"[externals]/next/dist/compiled/@opentelemetry/api [external] (next/dist/compiled/@opentelemetry/api, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("next/dist/compiled/@opentelemetry/api", () => require("next/dist/compiled/@opentelemetry/api"));

module.exports = mod;
}),"[externals]/next/dist/compiled/next-server/app-page-turbo.runtime.dev.js [external] (next/dist/compiled/next-server/app-page-turbo.runtime.dev.js, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("next/dist/compiled/next-server/app-page-turbo.runtime.dev.js", () => require("next/dist/compiled/next-server/app-page-turbo.runtime.dev.js"));

module.exports = mod;
}),"[externals]/next/dist/compiled/next-server/app-route-turbo.runtime.dev.js [external] (next/dist/compiled/next-server/app-route-turbo.runtime.dev.js, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("next/dist/compiled/next-server/app-route-turbo.runtime.dev.js", () => require("next/dist/compiled/next-server/app-route-turbo.runtime.dev.js"));

module.exports = mod;
}),"[externals]/next/dist/server/app-render/action-async-storage.external.js [external] (next/dist/server/app-render/action-async-storage.external.js, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("next/dist/server/app-render/action-async-storage.external.js", () => require("next/dist/server/app-render/action-async-storage.external.js"));

module.exports = mod;
}),"[externals]/next/dist/server/app-render/after-task-async-storage.external.js [external] (next/dist/server/app-render/after-task-async-storage.external.js, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("next/dist/server/app-render/after-task-async-storage.external.js", () => require("next/dist/server/app-render/after-task-async-storage.external.js"));

module.exports = mod;
}),"[externals]/next/dist/server/app-render/work-async-storage.external.js [external] (next/dist/server/app-render/work-async-storage.external.js, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("next/dist/server/app-render/work-async-storage.external.js", () => require("next/dist/server/app-render/work-async-storage.external.js"));

module.exports = mod;
}),"[externals]/next/dist/server/app-render/work-unit-async-storage.external.js [external] (next/dist/server/app-render/work-unit-async-storage.external.js, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("next/dist/server/app-render/work-unit-async-storage.external.js", () => require("next/dist/server/app-render/work-unit-async-storage.external.js"));

module.exports = mod;
}),"[externals]/next/dist/server/runtime-reacts.external.js [external] (next/dist/server/runtime-reacts.external.js, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("next/dist/server/runtime-reacts.external.js", () => require("next/dist/server/runtime-reacts.external.js"));

module.exports = mod;
}),"[externals]/next/dist/shared/lib/no-fallback-error.external.js [external] (next/dist/shared/lib/no-fallback-error.external.js, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("next/dist/shared/lib/no-fallback-error.external.js", () => require("next/dist/shared/lib/no-fallback-error.external.js"));

module.exports = mod;
}),"[externals]/node:crypto [external] (node:crypto, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:crypto", () => require("node:crypto"));

module.exports = mod;
}),"[externals]/node:stream [external] (node:stream, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:stream", () => require("node:stream"));

module.exports = mod;
}),"[externals]/path [external] (path, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("path", () => require("path"));

module.exports = mod;
})];

//# sourceMappingURL=%5Broot-of-the-server%5D__1aorr3l750qam._.js.map