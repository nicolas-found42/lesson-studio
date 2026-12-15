import { Suspense } from "react";
import { googleEnabled } from "@/lib/config";
import AuthForm from "@/components/AuthForm";
import { authNotice } from "@/lib/auth-messages";

export const metadata = { title: "Log in · Lesson Studio" };

async function Form({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  const { error } = await searchParams;
  return <AuthForm google={googleEnabled()} mode="login" notice={authNotice(error)} />;
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <Suspense fallback={null}>
      <Form searchParams={searchParams} />
    </Suspense>
  );
}
