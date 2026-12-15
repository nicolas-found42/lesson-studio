import AuthForm from "@/components/AuthForm";
import { Suspense } from "react";
import { connection } from "next/server";
import { requireApproval, googleEnabled } from "@/lib/config";

export const metadata = { title: "Sign up · Lesson Studio" };

export default function SignupPage() {
  return <Suspense fallback={null}><SignupForm /></Suspense>;
}

async function SignupForm() {
  await connection();
  return <AuthForm google={googleEnabled()} mode="signup" inviteOnly={requireApproval()} />;
}
