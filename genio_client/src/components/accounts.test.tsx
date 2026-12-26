/** Account UX tests — SSR markup (no jsdom): key gate tabs, register copy,
 *  account panel shell, Command Center account entry point.
 *  Live flows (register → outbox, quota 10/day, plan ordering) are covered by
 *  backend tests + browser E2E against the running services.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup as render } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import KeyGate from "./KeyGate";
import AccountPanel from "./AccountPanel";
import CommandCenter from "./CommandCenter";
import Landing from "../pages/Landing";

const noop = () => true;

function cc(apiKey = ""): string {
  return render(
    <CommandCenter
      chat={[]}
      connected={true}
      agentStatus={{ kind: "idle" }}
      telemetry={null}
      pendingApproval={null}
      onSend={noop}
      onApprove={noop}
      onKill={() => undefined}
      onReconnect={() => undefined}
      onForgetKey={() => undefined}
      onSwitchMode={() => undefined}
      onSpeak={() => undefined}
      inputValue=""
      onInputChange={() => undefined}
      inputRef={{ current: null }}
      onSubmit={() => undefined}
      onInputKeyDown={() => undefined}
      onMic={() => undefined}
      recording={false}
      recTimer={0}
      micError={null}
      sendError={null}
      attachments={[]}
      onRemoveAttachment={() => undefined}
      onFileChange={() => undefined}
      onDrop={() => undefined}
      apiKey={apiKey}
    />,
  );
}

describe("KeyGate (login + email registration tabs)", () => {
  it("renders both tabs and the API-key form first", () => {
    const html = render(<KeyGate onUnlock={async () => true} />);
    expect(html).toContain('role="tablist"');
    expect(html).toContain("دخول بالمفتاح");
    expect(html).toContain("إنشاء مفتاح جديد");
    expect(html).toContain('id="genio-api-key"');
    expect(html).toContain("ادخل للـ Command Center");
    // never exposes or pre-fills any key
    expect(html).not.toMatch(/gk_[0-9a-f]{10}_/);
  });

  it("state is honest before registration: no fake success card", () => {
    const html = render(<KeyGate onUnlock={async () => true} apiBase="http://tn:8000" />);
    expect(html).not.toContain('data-testid="register-success"');
    expect(html).not.toContain("Inbox");
  });
});

describe("AccountPanel", () => {
  it("renders a modal shell with close + refresh and no admin tab for loading state", () => {
    const html = render(<AccountPanel apiKey="gk_prefix_secret" onClose={() => undefined} />);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('data-testid="account-panel"');
    expect(html).toContain("الحساب والاشتراك");
    expect(html).toContain("جاري تحميل الحساب");
    expect(html).toContain("الحساب");
    expect(html).toContain("الاشتراك");
    // admin tab only appears after the server confirms the admin role
    expect(html).not.toContain(">الأدمين<");
    // raw key passed as prop must never be rendered into the DOM
    expect(html).not.toContain("gk_prefix_secret");
  });
});

describe("CommandCenter account entry", () => {
  it("shows the account button only when an API key is present", () => {
    expect(cc("")).not.toContain('data-testid="open-account"');
    const html = cc("gk_test_key");
    expect(html).toContain('data-testid="open-account"');
    expect(html).toContain("الحساب");
    // panel stays closed until clicked
    expect(html).not.toContain('data-testid="account-panel"');
  });

  it("localizes the composer shell in Tunisian and never leaks a raw key", () => {
    const html = cc("gk_test_key");
    expect(html).toContain("اكتب طلبك بالدارجة");
    expect(html).toContain("Enter يبعث");
    expect(html).not.toContain("gk_test_key");
  });
});

describe("Landing accounts / quotas / roles sections", () => {
  it("renders accounts, pricing and roles sections with factual quotas and plans", () => {
    const html = render(
      <MemoryRouter initialEntries={["/"]}>
        <Landing />
      </MemoryRouter>,
    );
    expect(html).toContain("حسابك ومفتاح API");
    expect(html).toContain("الحصص والاشتراكات");
    expect(html).toContain("الأدوار والأمان");
    expect(html).toContain("10 رسائل/اليوم");
    expect(html).toContain("1 TND");
    expect(html).toContain("20 TND");
    expect(html).toContain("v5.1.0");
    expect(html).toContain("azmi.hitech@gmail.com");
    expect(html).toContain("azmi@hitech.tn");
    // Honest limit: manual validation, no automatic payment gateway yet.
    expect(html).toContain("ما فمّاش دفع إلكتروني آلي");
    // Platform matrix stays truthful for this release.
    expect(html).toContain("Linux (AppImage / DEB)");
    expect(html).toContain("Docker");
  });
});
