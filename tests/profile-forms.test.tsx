// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";

const saveName = vi.hoisted(() => vi.fn());
const saveLanguages = vi.hoisted(() => vi.fn());
vi.mock("@/lib/profile/actions", () => ({
  saveDisplayNameAction: saveName,
  saveLanguagesAction: saveLanguages,
}));

import { ProfileLanguages } from "@/components/me/profile-languages";
import { ProfileNameForm } from "@/components/me/profile-name-form";
import { ToastProvider } from "@/components/ui/toast";

function renderIn(node: React.ReactNode) {
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <ToastProvider>{node}</ToastProvider>
    </NextIntlClientProvider>,
  );
}
async function click(el: Element) {
  await act(async () => {
    fireEvent.click(el);
  });
}

beforeEach(() => {
  saveName.mockReset();
  saveLanguages.mockReset();
});
afterEach(cleanup);

describe("ProfileNameForm", () => {
  it("shows the first-name hint and keeps Save off until the name changes", () => {
    renderIn(<ProfileNameForm initial="Mina Park" />);
    expect(screen.getByText(/Others see only your first name/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" }).getAttribute("aria-disabled")).toBe("true");
  });

  it("checks the name before calling the server", async () => {
    renderIn(<ProfileNameForm initial="Mina" />);
    const input = screen.getByLabelText("Display name");
    fireEvent.change(input, { target: { value: "   " } });
    await click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toBe("Enter a name.");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(input, { target: { value: "x".repeat(31) } });
    await click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toBe("Use 30 characters or fewer.");
    expect(saveName).not.toHaveBeenCalled();
  });

  it("saves the trimmed name and shows a toast", async () => {
    saveName.mockResolvedValue({ kind: "done", displayName: "Mina Kim" });
    renderIn(<ProfileNameForm initial="Mina" />);
    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: " Mina Kim " } });
    await click(screen.getByRole("button", { name: "Save" }));
    expect(saveName).toHaveBeenCalledWith(" Mina Kim ");
    expect((screen.getByLabelText("Display name") as HTMLInputElement).value).toBe("Mina Kim");
    expect(screen.getByText("Your name is saved.")).toBeTruthy();
  });

  it("shows a plain error when saving fails", async () => {
    saveName.mockResolvedValue({ kind: "failed", key: "DEFAULT" });
    renderIn(<ProfileNameForm initial="Mina" />);
    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "Leo" } });
    await click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toBe("We couldn't save this. Try again.");
  });
});

describe("ProfileLanguages", () => {
  it("needs at least one language and saves in chip order", async () => {
    saveLanguages.mockResolvedValue({ kind: "done" });
    renderIn(<ProfileLanguages initial={["KO"]} />);
    const save = screen.getByRole("button", { name: "Save languages" });
    expect(save.getAttribute("aria-disabled")).toBe("true");

    await click(screen.getByRole("button", { name: "Korean" }));
    expect(screen.getByText("Choose at least one language.")).toBeTruthy();
    expect(save.getAttribute("aria-disabled")).toBe("true");

    await click(screen.getByRole("button", { name: "Japanese" }));
    await click(screen.getByRole("button", { name: "English" }));
    expect(save.getAttribute("aria-disabled")).toBeNull();
    await click(save);
    expect(saveLanguages).toHaveBeenCalledWith(["EN", "JA"]);
    expect(screen.getByText("Your languages are saved.")).toBeTruthy();
    expect(save.getAttribute("aria-disabled")).toBe("true");
  });
});
