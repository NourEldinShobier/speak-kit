import { Button } from "@speakkit/ui";

interface Props {
  onAction: () => void;
  title?: string;
  body?: string;
  action?: string | undefined;
  /** "Open app" is the primary button; "Try again" is the plain one */
  variant?: "primary" | "secondary";
}

/** The pink problem banner, the same in the popup, the options page and the side panel. Without texts it says the app is not running. */
export const PinkBanner = ({ onAction, title = "Speak Kit isn't running", body = "Open the app. This connects by itself.", action = "Open app", variant = "primary" }: Props) => (
  <section className="sk-pink" role="alert">
    <b>{title}</b>
    <p>{body}</p>
    <Button variant={variant} onClick={onAction}>
      {action}
    </Button>
  </section>
);
