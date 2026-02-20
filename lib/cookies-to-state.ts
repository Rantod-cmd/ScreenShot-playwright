/**
 * cookies-to-state.ts
 *
 * Utility ที่แปลง facebook.json (format จาก Cookie Editor extension)
 * ไปเป็น state.json (format ของ Playwright storageState)
 *
 * ใช้เพียงแค่ export คุกกี้จาก Facebook ใหม่ลง facebook.json
 * แล้วระบบจะ auto-sync state.json ให้เองทุกครั้ง
 */

import fs from "fs";
import path from "path";

export interface FacebookCookie {
    domain: string;
    expirationDate?: number;
    hostOnly?: boolean;
    httpOnly: boolean;
    name: string;
    path: string;
    sameSite: string;
    secure: boolean;
    session?: boolean;
    storeId?: string;
    value: string;
    id?: number;
}

export interface PlaywrightCookie {
    name: string;
    value: string;
    domain: string;
    path: string;
    expires: number;
    httpOnly: boolean;
    secure: boolean;
    sameSite: "Strict" | "Lax" | "None";
}

export interface PlaywrightState {
    cookies: PlaywrightCookie[];
    origins: Array<{ origin: string; localStorage: any[] }>;
}

/**
 * แปลง sameSite จาก format ของ browser extension → format ของ Playwright
 */
function mapSameSite(raw: string): "Strict" | "Lax" | "None" {
    const s = (raw || "").toLowerCase();
    if (s === "strict") return "Strict";
    if (s === "lax") return "Lax";
    // no_restriction, none, unspecified → None
    return "None";
}

/**
 * อ่าน facebook.json แล้วแปลงเป็น PlaywrightState
 * และบันทึกเป็น state.json อัตโนมัติ
 *
 * @param facebookJsonPath  path ไปยัง facebook.json
 * @param stateJsonPath     path ที่จะ save state.json
 * @returns PlaywrightCookie[] ที่ถูก map แล้ว
 */
export function syncStateFromFacebookCookies(
    facebookJsonPath: string,
    stateJsonPath: string
): PlaywrightCookie[] {
    if (!fs.existsSync(facebookJsonPath)) {
        throw new Error(`[cookies-to-state] ไม่พบไฟล์: ${facebookJsonPath}`);
    }

    const raw: FacebookCookie[] = JSON.parse(
        fs.readFileSync(facebookJsonPath, "utf-8")
    );

    const mapped: PlaywrightCookie[] = raw.map((c) => ({
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path || "/",
        expires: c.expirationDate != null ? c.expirationDate : -1,
        httpOnly: !!c.httpOnly,
        secure: !!c.secure,
        sameSite: mapSameSite(c.sameSite),
    }));

    const state: PlaywrightState = {
        cookies: mapped,
        origins: [],
    };

    fs.writeFileSync(stateJsonPath, JSON.stringify(state, null, 2), "utf-8");
    console.log(
        `[cookies-to-state] ✅ Synced ${mapped.length} cookies → ${path.basename(stateJsonPath)}`
    );

    return mapped;
}
