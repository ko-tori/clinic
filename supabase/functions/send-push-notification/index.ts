import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const DEFAULT_VAPID_PUBLIC_KEY =
  "BOzH3X9OYZ5amOVOGiQEcfYb2lyc9uFjmyeiiewbwH2qT3xPn5GRcta2q-1qtN8Z0R1fiUrdZvi5cDfRKlcrteY";

const VALID_TYPES = new Set([
  "beginner_clinic_signup",
  "beginner_clinic_lottery_results",
  "intermediate_clinic_signup",
  "opengym_signup",
  "opengym_lottery_results",
  "feedback_results",
]);

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

function buildPayload(
  type: string,
  meta: {
    sessionTitle?: string;
    sessionDate?: string;
    action?: string;
    signupStatus?: string | null;
    waitlistOrder?: number | null;
  }
) {
  const titleLabel = meta.sessionTitle || "";
  const dateSuffix = meta.sessionDate ? ` (${meta.sessionDate})` : "";

  switch (type) {
    case "beginner_clinic_signup":
      return {
        title: "Beginner Clinic Sign-Up Open",
        body: `${titleLabel || "Beginner Clinic"}${dateSuffix} is now open for sign-ups!`,
        url: "/",
        tag: `beginner-clinic-signup-${meta.sessionDate || "latest"}`,
      };
    case "beginner_clinic_lottery_results":
      return {
        title: "Beginner Clinic Lottery Results",
        body:
          meta.signupStatus === "selected"
            ? `You were selected for ${titleLabel || "Beginner Clinic"}${dateSuffix}!`
            : meta.waitlistOrder
              ? `You are #${meta.waitlistOrder} on the waitlist for ${titleLabel || "Beginner Clinic"}${dateSuffix}.`
              : `Lottery results are posted for ${titleLabel || "Beginner Clinic"}${dateSuffix}.`,
        url: "/",
        tag: `beginner-clinic-lottery-${meta.sessionDate || "latest"}`,
      };
    case "intermediate_clinic_signup":
      return {
        title: "Intermediate Clinic Sign-Up Open",
        body: `${titleLabel || "Intermediate Clinic"}${dateSuffix} is now open for sign-ups!`,
        url: "/",
        tag: `intermediate-clinic-signup-${meta.sessionDate || "latest"}`,
      };
    case "opengym_signup":
      return {
        title: "Open Gym Sign-Up Open",
        body: `${titleLabel || "Open Gym"}${dateSuffix} is now open for sign-ups!`,
        url: "/opengym/",
        tag: `opengym-signup-${meta.sessionDate || "latest"}`,
      };
    case "opengym_lottery_results":
      return {
        title: "Open Gym Lottery Results",
        body:
          meta.signupStatus === "selected"
            ? `You were selected for ${titleLabel || "Open Gym"}${dateSuffix}!`
            : meta.waitlistOrder
              ? `You are #${meta.waitlistOrder} on the waitlist for ${titleLabel || "Open Gym"}${dateSuffix}.`
              : `Lottery results are posted for ${titleLabel || "Open Gym"}${dateSuffix}.`,
        url: "/opengym/",
        tag: `opengym-lottery-${meta.sessionDate || "latest"}`,
      };
    case "feedback_results":
      if (meta.action === "approve" || meta.action === "promote") {
        return {
          title: "Congratulations! Promoted to Intermediate",
          body: "You've been promoted to Intermediate! Visit your profile to see your promotion and Intermediate Clinic notification settings.",
          url: "/profile/?tab=feedback",
          tag: "ccuc-promotion",
        };
      }
      if (meta.action === "reply") {
        return {
          title: "Organizer Replied to Your Feedback",
          body: "An organizer replied to your clinic feedback. Visit your profile to view their response.",
          url: "/profile/?tab=feedback",
          tag: "ccuc-feedback-reply",
        };
      }
      if (meta.action === "note") {
        return {
          title: "New Coach Feedback",
          body: "A coach added a new note to your profile. Visit your profile to view it.",
          url: "/profile/?tab=feedback",
          tag: "ccuc-feedback",
        };
      }
      return {
        title: "Coach Feedback Available",
        body: "A coach responded to your feedback request. Visit your profile to view their note.",
        url: "/profile/?tab=feedback",
        tag: "ccuc-feedback",
      };
    default:
      return {
        title: "CCUC Volleyball",
        body: "You have a new update.",
        url: "/",
        tag: "ccuc-update",
      };
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY") || DEFAULT_VAPID_PUBLIC_KEY;
    const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY") || "";
    const vapidSubject = Deno.env.get("VAPID_SUBJECT") || "mailto:admin@clinic.yoip.io";

    const serviceClient = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false },
    });

    const cronToken = req.headers.get("x-cron-token") || "";
    let isAuthorized = false;
    let triggerSource: "cron" | "admin" = "admin";
    let triggeredBy: string | null = null;

    if (cronToken) {
      const { data: cronOk, error: cronErr } = await serviceClient.rpc(
        "verify_push_cron_token",
        { p_token: cronToken }
      );
      if (!cronErr && cronOk === true) {
        isAuthorized = true;
        triggerSource = "cron";
        triggeredBy = "Scheduled (pg_cron)";
      }
    }

    if (!isAuthorized) {
      const authHeader = req.headers.get("Authorization") || "";
      if (!authHeader.startsWith("Bearer ")) {
        return jsonResponse({ ok: false, error: "Unauthorized" }, 401);
      }

      // Verify caller is an authenticated Clinic or Open Gym admin
      const userClient = createClient(supabaseUrl, supabaseAnonKey, {
        global: { headers: { Authorization: authHeader } },
        auth: { persistSession: false },
      });

      const { data: userData, error: userErr } = await userClient.auth.getUser();
      if (userErr || !userData?.user) {
        return jsonResponse({ ok: false, error: "Invalid session" }, 401);
      }

      const [clinicAdminRes, ogAdminRes] = await Promise.all([
        userClient.rpc("is_clinic_admin"),
        userClient.rpc("is_opengym_admin"),
      ]);

      if (!clinicAdminRes.data && !ogAdminRes.data) {
        return jsonResponse({ ok: false, error: "Admin access required" }, 403);
      }

      triggerSource = "admin";
      triggeredBy =
        userData.user.user_metadata?.name ||
        userData.user.email ||
        userData.user.phone ||
        "Admin";
    }

    const body = await req.json();
    const type = String(body?.type || "");
    const sessionId = body?.sessionId || null;
    const playerPhone = body?.playerPhone || null;
    const eventKey = body?.eventKey ? String(body.eventKey) : null;
    const action = body?.action ? String(body.action) : undefined;
    let sessionTitle = body?.sessionTitle ? String(body.sessionTitle) : "";
    let sessionDate = body?.sessionDate ? String(body.sessionDate) : "";

    if (!VALID_TYPES.has(type)) {
      return jsonResponse({ ok: false, error: `Invalid notification type: ${type}` }, 400);
    }

    if (!vapidPrivateKey) {
      return jsonResponse({
        ok: false,
        skipped: true,
        error: "VAPID_PRIVATE_KEY secret is not configured in Supabase Edge Functions.",
      });
    }

    // Deduplicate if eventKey already dispatched
    if (eventKey) {
      const { data: existingLog } = await serviceClient
        .from("notification_dispatch_log")
        .select("id")
        .eq("event_key", eventKey)
        .maybeSingle();
      if (existingLog) {
        return jsonResponse({ ok: true, skipped: true, reason: "already_dispatched" });
      }
    }

    // Verify session is live (is_active) and enrich title/date from DB
    if (sessionId) {
      const table = type.startsWith("opengym") ? "opengym_sessions" : "clinic_sessions";
      const { data: sess } = await serviceClient
        .from(table)
        .select("title, session_date, is_active")
        .eq("id", sessionId)
        .maybeSingle();
      if (!sess || !sess.is_active) {
        return jsonResponse({ ok: true, skipped: true, reason: "session_not_live" });
      }
      sessionTitle = sessionTitle || sess.title || "";
      sessionDate = sessionDate || sess.session_date || "";
    }

    const { data: targets, error: targetsErr } = await serviceClient.rpc(
      "get_push_targets_for_event",
      {
        p_event_type: type,
        p_session_id: sessionId,
        p_player_phone: playerPhone,
      }
    );

    if (targetsErr) {
      throw targetsErr;
    }

    const rows = Array.isArray(targets) ? targets : [];
    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

    let sentCount = 0;
    let failedCount = 0;
    const staleIds: string[] = [];
    const recipientResults: Array<{
      player_phone: string | null;
      player_name: string | null;
      status: "sent" | "stale" | "failed";
      status_code?: number;
      signup_status?: string | null;
      waitlist_order?: number | null;
    }> = [];

    const summaryPayload = buildPayload(type, {
      sessionTitle,
      sessionDate,
      action,
    });

    await Promise.allSettled(
      rows.map(async (row) => {
        const payload = buildPayload(type, {
          sessionTitle,
          sessionDate,
          action,
          signupStatus: row.signup_status,
          waitlistOrder: row.waitlist_order,
        });

        try {
          await webpush.sendNotification(
            {
              endpoint: row.endpoint,
              keys: {
                p256dh: row.p256dh,
                auth: row.auth,
              },
            },
            JSON.stringify(payload)
          );
          sentCount += 1;
          recipientResults.push({
            player_phone: row.player_phone || null,
            player_name: row.player_name || null,
            status: "sent",
            signup_status: row.signup_status ?? null,
            waitlist_order: row.waitlist_order ?? null,
          });
        } catch (err: unknown) {
          const statusCode =
            typeof err === "object" && err !== null && "statusCode" in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            staleIds.push(row.subscription_id);
            recipientResults.push({
              player_phone: row.player_phone || null,
              player_name: row.player_name || null,
              status: "stale",
              status_code: statusCode,
              signup_status: row.signup_status ?? null,
              waitlist_order: row.waitlist_order ?? null,
            });
          } else {
            failedCount += 1;
            recipientResults.push({
              player_phone: row.player_phone || null,
              player_name: row.player_name || null,
              status: "failed",
              status_code: statusCode || undefined,
              signup_status: row.signup_status ?? null,
              waitlist_order: row.waitlist_order ?? null,
            });
            console.error("Web push send failed:", statusCode, err);
          }
        }
      })
    );

    if (staleIds.length > 0) {
      await serviceClient.from("push_subscriptions").delete().in("id", staleIds);
    }

    const logEventKey = eventKey || `manual:${type}:${crypto.randomUUID()}`;
    await serviceClient.from("notification_dispatch_log").upsert(
      {
        event_key: logEventKey,
        event_type: type,
        title: summaryPayload.title,
        body: summaryPayload.body,
        session_id: sessionId || null,
        session_title: sessionTitle || null,
        session_date: sessionDate || null,
        player_phone: playerPhone || null,
        recipient_count: rows.length,
        sent_count: sentCount,
        failed_count: failedCount,
        removed_stale: staleIds.length,
        trigger_source: triggerSource,
        triggered_by: triggeredBy,
        recipients: recipientResults,
      },
      { onConflict: "event_key" }
    );

    return jsonResponse({
      ok: true,
      recipient_count: rows.length,
      sent_count: sentCount,
      failed_count: failedCount,
      removed_stale: staleIds.length,
    });
  } catch (err) {
    console.error("send-push-notification error:", err);
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : "Internal error" },
      500
    );
  }
});
