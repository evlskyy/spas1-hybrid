import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export function jwtAssuranceLevel(token: string) {
  const payload = token.split(".")[1];
  if (!payload || !/^[A-Za-z0-9_-]+$/.test(payload)) return "";
  try {
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = JSON.parse(atob(base64 + "=".repeat((4 - base64.length % 4) % 4)));
    return typeof decoded.aal === "string" ? decoded.aal : "";
  } catch {
    return "";
  }
}

export async function isMfaSatisfied(
  adminClient: SupabaseClient<any, any, any, any, any>,
  userId: string,
  token: string,
) {
  const { data, error } = await adminClient
    .from("spas1_mfa_enforced_users")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("Status 2FA akun tidak dapat diperiksa.");
  return !data || jwtAssuranceLevel(token) === "aal2";
}

export async function isSuperSpas1MfaSatisfied(
  adminClient: SupabaseClient<any, any, any, any, any>,
  userId: string,
  token: string,
) {
  const { data, error } = await adminClient
    .from("spas1_mfa_enforced_users")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("Status 2FA akun SUPER SPAS1 tidak dapat diperiksa.");
  return Boolean(data) && jwtAssuranceLevel(token) === "aal2";
}
