// Rules and messages for the signed-in admin's own password change. Kept in
// a plain module so they can be unit-tested without a browser or Supabase.

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 72; // bcrypt ignores anything longer

/** Returns an error message, or null when the pair can be sent. */
export function validateNewPassword(password, confirmation) {
  if (typeof password !== "string" || password.length === 0) {
    return "Enter a new password.";
  }
  if (password.trim().length === 0) {
    return "The password can't be only spaces.";
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Use at most ${MAX_PASSWORD_LENGTH} characters.`;
  }
  if (password !== confirmation) {
    return "The two passwords don't match.";
  }
  return null;
}

/** Turns a Supabase Auth error from updateUser into an admin-facing message. */
export function passwordChangeErrorMessage(error) {
  const code = error && typeof error === "object" ? error.code : undefined;
  switch (code) {
    case "same_password":
      return "That's already your password. Choose a different one.";
    case "weak_password":
      return "That password is too easy to guess. Try a longer one with a mix of letters, numbers and symbols.";
    case "reauthentication_needed":
    case "session_not_found":
    case "session_expired":
      return "For security, sign out, sign in again, and then change your password.";
    default:
      return "Couldn't change the password. Please try again.";
  }
}
