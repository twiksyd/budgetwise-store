import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MIN_PASSWORD_LENGTH,
  passwordChangeErrorMessage,
  validateNewPassword,
} from "../src/lib/admin-password.mjs";

test("new password rules", () => {
  assert.equal(validateNewPassword("", ""), "Enter a new password.");
  assert.match(validateNewPassword("        ", "        "), /only spaces/);
  assert.match(validateNewPassword("short1!", "short1!"), new RegExp(`at least ${MIN_PASSWORD_LENGTH}`));
  assert.match(validateNewPassword("x".repeat(73), "x".repeat(73)), /at most 72/);
  assert.equal(validateNewPassword("correct horse", "correct h0rse"), "The two passwords don't match.");
  assert.equal(validateNewPassword("correct horse", "correct horse"), null);
  assert.equal(validateNewPassword(" leading space ok", " leading space ok"), null, "spaces are kept, not trimmed");
});

test("Supabase errors become admin-facing messages", () => {
  assert.match(passwordChangeErrorMessage({ code: "same_password" }), /already your password/);
  assert.match(passwordChangeErrorMessage({ code: "weak_password", message: "internal" }), /too easy to guess/);
  assert.match(passwordChangeErrorMessage({ code: "reauthentication_needed" }), /sign in again/);
  assert.match(passwordChangeErrorMessage({ code: "session_not_found" }), /sign in again/);
  assert.equal(passwordChangeErrorMessage({ code: "unexpected", message: "db detail" }), "Couldn't change the password. Please try again.");
  assert.equal(passwordChangeErrorMessage(null), "Couldn't change the password. Please try again.");
});

test("the page is admin-only and the form only changes the signed-in account", () => {
  const page = readFileSync("src/app/admin/(protected)/account/password/page.tsx", "utf8");
  assert.match(page, /await requireAdmin\(\)/);
  const form = readFileSync("src/components/admin/change-password-form.tsx", "utf8");
  assert.match(form, /supabase\.auth\.updateUser\(\{ password \}\)/);
  assert.doesNotMatch(form, /admin\.updateUserById|createAdminClient|SERVICE_ROLE|email:/, "no service role, no account switching");
  assert.doesNotMatch(form, /console\.|localStorage|sessionStorage/, "the password is never logged or stored");
});
