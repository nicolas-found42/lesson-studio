import { notFound } from "next/navigation";
import AuthForm from "@/components/AuthForm";

// Development only: the sign-in page's look without signing out. (The real pages are /login and /signup.)
export default function AuthPreview() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="relative z-10 mx-auto grid min-h-screen w-full max-w-md place-items-center px-4 py-10">
      <div className="card-shadow w-full rounded-[32px] bg-white/95 p-7 sm:p-9">
        <div className="mb-7 flex items-center gap-2 text-lg font-extrabold">
          <span className="h-3 w-3 rounded-full bg-blue" aria-hidden /> Lesson Studio
        </div>
        <AuthForm google mode="signup" notice="Google sign-in didn't finish. Please try again." />
      </div>
    </main>
  );
}
