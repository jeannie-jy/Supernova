"use server";

import { redirect } from "next/navigation";
import { completeVerification, sendVerification } from "../../src/auth/email-verification";
import { requireUser } from "../../src/auth/session";

export async function verifyEmail(form: FormData) {
  const token = form.get("token");
  const verified = typeof token === "string" && await completeVerification(token);
  redirect(verified ? "/verify-email?status=verified" : "/verify-email?status=invalid");
}

export async function resendVerification() {
  const user = await requireUser("/create");
  let status = "sent";
  try {
    if (!(await sendVerification(user.id))) status = "limited";
  } catch {
    status = "unavailable";
  }
  redirect(`/create?verification=${status}`);
}
