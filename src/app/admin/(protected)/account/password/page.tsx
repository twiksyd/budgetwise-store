import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/admin";
import { ChangePasswordForm } from "@/components/admin/change-password-form";

export const metadata: Metadata = {
  title: "Change password",
  robots: { index: false, follow: false },
};

export default async function ChangePasswordPage() {
  const admin = await requireAdmin();

  return (
    <div className="mx-auto flex max-w-sm flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Change password
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Sets a new password for{" "}
          <span className="text-foreground font-medium break-all">
            {admin.email ?? "your account"}
          </span>
          . Google sign-in keeps working too.
        </p>
      </div>
      <ChangePasswordForm />
    </div>
  );
}
