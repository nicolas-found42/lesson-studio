export const metadata = { title: "Terms of service · Lesson Studio" };

// Who people write to with questions. Keep in step with the privacy page.
const CONTACT_EMAIL = "aj@found42.com";

export default function TermsPage() {
  return (
    <>
      <h1>Terms of service</h1>
      <p className="text-muted">Last updated: December 2026</p>
      <p>
        Lesson Studio is a tool, run by Found42, for turning Claude skills and plugins into how-to lessons. By creating an account or signing in, you agree to
        these terms.
      </p>

      <h2>Using the service</h2>
      <ul>
        <li>Use it for lawful, work-related teaching content. Do not use it to make content that is illegal, harmful or misleading, or that infringes someone else’s rights.</li>
        <li>You are responsible for what you put in. Do not enter passwords, customer data or other confidential information.</li>
        <li>Keep your sign-in private. Daily limits on videos may apply, and access can be paused or removed at any time.</li>
      </ul>

      <h2>Your content</h2>
      <p>
        You keep ownership of the lessons you create. You allow us to store and process them, including sending text and screenshots to your configured AI providers, only to run the service for you.
      </p>

      <h2>AI-written content</h2>
      <p>
        Outlines, scripts and slides are drafted by AI and can contain mistakes. Check every lesson for accuracy before you share it.
      </p>

      <h2>No guarantee</h2>
      <p>
        The service is provided as it is, while it is being tested. It may change, be unavailable, or be withdrawn, and we cannot promise it will be
        error-free. To the extent the law allows, we are not liable for losses from using it.
      </p>

      <h2>Contact</h2>
      <p>
        Questions about these terms: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. See also our <a href="/privacy">privacy policy</a>.
      </p>
    </>
  );
}
