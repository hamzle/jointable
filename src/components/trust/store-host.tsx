"use client";

import { ExternalLink, Handshake, Pencil, Store } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import * as React from "react";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { useRouter } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { rpcErrorMessage } from "@/lib/rpc/messages";
import { removeStoreHost, saveStoreHost } from "@/lib/rpc/user";
import { STORE_TYPES, storeHostSchema, type StoreHostField, type StoreHostInput } from "@/lib/store/schema";
import { STORE_URL_MAX } from "@/lib/store/url";
import { createClient } from "@/lib/supabase/client";
import type { TrustStore } from "@/lib/trust/status";

const FIELD_CLASS =
  "h-12 w-full min-w-0 rounded-input border border-border-strong bg-surface px-4 text-body text-ink aria-invalid:border-destructive";

export type StoreArea = { code: string; label: string };

/**
 * 점포 호스트(D-21a, JT-312). Me의 신뢰 인증 화면에서 점포 이름·유형·지역·주소·점포 주소(지도 또는 홈페이지)를 입력한다.
 * 저장은 save_store_host, 해제는 remove_store_host(RPC만). 점포 주소는 앱이 먼저 거르고 DB가 최종 판단한다.
 * 저장하면 그 계정 전용 장소가 생기고, 개설 2단계의 "Your store" 탭에서 그 장소로 연다(D-21b).
 */
export function StoreHost({ store, areas }: { store: TrustStore | null; areas: StoreArea[] }) {
  const t = useTranslations("trust.store");
  const locale = useLocale();
  const [editing, setEditing] = React.useState(false);
  const [removing, setRemoving] = React.useState(false);
  const area = store ? areas.find((a) => a.code === store.areaCode)?.label : undefined;

  return (
    <section aria-labelledby="trust-store" className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4" data-testid="store-host">
      <h2 id="trust-store" className="text-title text-ink">
        {t("title")}
      </h2>
      {store ? (
        <div className="flex flex-col gap-2" data-testid="store-summary">
          <div className="flex items-start gap-2">
            <Store {...ICON_PROPS} className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-label text-ink">{store.name}</span>
              <span className="text-body-sm text-muted-foreground">{t(`types.${store.storeType}`)}</span>
              <span className="text-body-sm text-muted-foreground">{area ? `${area}, ${store.address}` : store.address}</span>
            </div>
            <Button variant="quiet" size="icon" aria-label={t("edit")} onClick={() => setEditing(true)}>
              <Pencil {...ICON_PROPS} />
            </Button>
          </div>
          <a
            href={store.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 w-fit items-center gap-1 text-label text-indigo-600 underline-offset-4 hover:underline"
          >
            {t(`urlKinds.${store.urlKind}`)}
            <ExternalLink {...ICON_PROPS} className="size-4" />
          </a>
          {store.partner ? (
            <p className="flex items-start gap-2 text-body-sm text-ink" data-testid="store-partner">
              <Handshake {...ICON_PROPS} className="mt-0.5 size-4 shrink-0 text-soju-700" />
              {t("partner", { place: locale === "ko" ? store.partner.nameKo : (store.partner.nameEn ?? store.partner.nameKo) })}
            </p>
          ) : null}
          <p className="text-caption text-muted-foreground">{t("visible")}</p>
          <Button variant="quiet" className="w-full" onClick={() => setRemoving(true)}>
            {t("remove")}
          </Button>
        </div>
      ) : (
        <>
          <p className="text-body-sm text-muted-foreground">{t("intro")}</p>
          <Button variant="secondary" className="w-full" onClick={() => setEditing(true)}>
            {t("add")}
          </Button>
        </>
      )}

      <StoreSheet open={editing} store={store} areas={areas} onClose={() => setEditing(false)} />
      <RemoveStoreSheet open={removing} onClose={() => setRemoving(false)} />
    </section>
  );
}

type Errors = Partial<Record<StoreHostField, string>>;

function emptyInput(store: TrustStore | null, areas: StoreArea[]): StoreHostInput {
  return {
    name: store?.name ?? "",
    storeType: store?.storeType ?? STORE_TYPES[0],
    areaCode: store?.areaCode ?? areas[0]?.code ?? "",
    address: store?.address ?? "",
    url: store?.url ?? "",
  };
}

function StoreSheet({
  open,
  store,
  areas,
  onClose,
}: {
  open: boolean;
  store: TrustStore | null;
  areas: StoreArea[];
  onClose: () => void;
}) {
  const t = useTranslations("trust.store");
  const tErrors = useTranslations("errors");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const id = React.useId();
  const [value, setValue] = React.useState<StoreHostInput>(() => emptyInput(store, areas));
  const [errors, setErrors] = React.useState<Errors>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  // 열 때마다 저장된 값으로
  const [openedFor, setOpenedFor] = React.useState(false);
  if (open !== openedFor) {
    setOpenedFor(open);
    if (open) {
      setValue(emptyInput(store, areas));
      setErrors({});
      setSubmitError(null);
    }
  }

  const set = <K extends StoreHostField>(field: K, next: StoreHostInput[K]) => {
    setValue((v) => ({ ...v, [field]: next }));
    setErrors((e) => ({ ...e, [field]: undefined }));
  };
  const message = (field: StoreHostField) =>
    field === "url" ? tErrors("rpc.INVALID_STORE_URL") : t(`errors.${field === "areaCode" ? "area" : field}`);

  async function save() {
    if (pending) return;
    const parsed = storeHostSchema.safeParse(value);
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as StoreHostField | undefined;
        if (field && !next[field]) next[field] = message(field);
      }
      setErrors(next);
      return;
    }
    setPending(true);
    try {
      const outcome = await saveStoreHost(createClient(), {
        p_name: parsed.data.name,
        p_store_type: parsed.data.storeType,
        p_area_code: parsed.data.areaCode,
        p_address: parsed.data.address,
        p_url: parsed.data.url,
      });
      if (outcome.ok) {
        onClose();
        router.refresh();
        return;
      }
      if (outcome.kind === "business" && outcome.code === "INVALID_STORE_URL") return setErrors({ url: message("url") });
      const text = rpcErrorMessage(outcome, locale);
      setSubmitError(text.kind === "message" ? tErrors(`rpc.${text.key}`, text.values) : tErrors("rpc.DEFAULT"));
    } finally {
      setPending(false);
    }
  }

  const field = (name: StoreHostField) => ({
    id: `${id}-${name}`,
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": [errors[name] ? `${id}-${name}-error` : null, name === "url" ? `${id}-url-hint` : null].filter(Boolean).join(" ") || undefined,
  });
  const errorText = (name: StoreHostField) =>
    errors[name] ? (
      <p id={`${id}-${name}-error`} className="text-caption text-destructive">
        {errors[name]}
      </p>
    ) : null;

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => (next ? null : onClose())}
      title={store ? t("editTitle") : t("addTitle")}
      footer={
        <div className="flex flex-col gap-2">
          {submitError ? (
            <p role="alert" className="text-caption text-destructive">
              {submitError}
            </p>
          ) : null}
          <Button className="w-full" aria-busy={pending || undefined} onClick={save} data-testid="store-save">
            {t("save")}
          </Button>
        </div>
      }
    >
      <form className="flex flex-col gap-4" noValidate onSubmit={(event) => event.preventDefault()}>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-name`} className="text-label text-ink">
            {t("name")}
          </label>
          <input {...field("name")} type="text" autoComplete="organization" value={value.name} onChange={(e) => set("name", e.target.value)} className={FIELD_CLASS} />
          {errorText("name")}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-storeType`} className="text-label text-ink">
            {t("type")}
          </label>
          <select {...field("storeType")} value={value.storeType} onChange={(e) => set("storeType", e.target.value as StoreHostInput["storeType"])} className={FIELD_CLASS}>
            {STORE_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`types.${type}`)}
              </option>
            ))}
          </select>
          {errorText("storeType")}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-areaCode`} className="text-label text-ink">
            {t("area")}
          </label>
          <select {...field("areaCode")} value={value.areaCode} onChange={(e) => set("areaCode", e.target.value)} className={FIELD_CLASS}>
            {areas.map((area) => (
              <option key={area.code} value={area.code}>
                {area.label}
              </option>
            ))}
          </select>
          {errorText("areaCode")}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-address`} className="text-label text-ink">
            {t("address")}
          </label>
          <input {...field("address")} type="text" autoComplete="street-address" value={value.address} onChange={(e) => set("address", e.target.value)} className={FIELD_CLASS} />
          {errorText("address")}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-url`} className="text-label text-ink">
            {t("url")}
          </label>
          <input
            {...field("url")}
            type="url"
            inputMode="url"
            autoComplete="url"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={STORE_URL_MAX}
            placeholder="https://"
            value={value.url}
            onChange={(e) => set("url", e.target.value)}
            className={FIELD_CLASS}
          />
          <p id={`${id}-url-hint`} className="text-caption text-muted-foreground">
            {t("urlHint")}
          </p>
          {errorText("url")}
        </div>
      </form>
    </BottomSheet>
  );
}

/** 해제 확인. 점포에서 열린 예정 모임이 있으면 서버가 거절한다(STORE_HAS_TABLES) */
function RemoveStoreSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations("trust.store");
  const tErrors = useTranslations("errors");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const [shownFor, setShownFor] = React.useState(false);
  if (open !== shownFor) {
    setShownFor(open);
    setError(null);
  }

  async function remove() {
    const outcome = await removeStoreHost(createClient());
    if (outcome.ok) {
      onClose();
      router.refresh();
      return;
    }
    const message = rpcErrorMessage(outcome, locale);
    setError(message.kind === "message" ? tErrors(`rpc.${message.key}`, message.values) : tErrors("rpc.DEFAULT"));
  }

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => (next ? null : onClose())}
      title={t("removeTitle")}
      description={t("removeBody")}
      footer={
        <div className="flex flex-col gap-2">
          {error ? (
            <p role="alert" className="text-caption text-destructive">
              {error}
            </p>
          ) : null}
          <Button variant="destructive" className="w-full" onClick={remove}>
            {t("removeConfirm")}
          </Button>
          <Button variant="quiet" offlineSafe className="w-full" onClick={onClose}>
            {t("keep")}
          </Button>
        </div>
      }
    />
  );
}
