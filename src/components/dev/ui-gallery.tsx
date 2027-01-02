"use client";

// 개발 전용 화면이라 섹션 제목과 예시 문구는 번역하지 않는다(사용자에게 노출되지 않음).
// 컴포넌트가 스스로 쓰는 문구(닫기, 상태 알약, 오류 등)는 messages 키를 쓴다.
import * as React from "react";
import { Inbox } from "lucide-react";
import { useTranslations } from "next-intl";

import { ProfileChip } from "@/components/slot/profile-chip";
import { SlotCard, type SlotCardData } from "@/components/slot/slot-card";
import { TableMeter } from "@/components/slot/table-meter";
import { TrustBadge } from "@/components/slot/trust-badge";
import { VenueBadge } from "@/components/slot/venue-badge";
import { WomenOnlyTag } from "@/components/slot/women-only-tag";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChips } from "@/components/ui/filter-chips";
import { ScreenState, type ScreenStatus } from "@/components/ui/screen-state";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill } from "@/components/ui/status-pill";
import { useToast } from "@/components/ui/toast";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-b border-border py-6">
      <h2 className="text-title">{title}</h2>
      {children}
    </section>
  );
}

// 갤러리용 고정 시각: 2026-12-20(토) 18:30 서울, 기준 시각은 같은 날 12:00 서울
const CARD_NOW = new Date("2026-12-20T03:00:00Z");
const SAMPLE_CARD: SlotCardData = {
  id: "00000000-0000-4000-c000-00000000d001",
  startTime: "2026-12-20T09:30:00Z",
  status: "open",
  title: "Samgyeopsal night in Yeonnam with locals and travelers who love grilled pork",
  group: "dining",
  venue: { name: "Jeon's Grill", areaLabel: "Hongdae / Yeonnam" },
  venueSource: "partner",
  walkMinutes: 7,
  meetingPoint: null,
  joined: 3,
  min: 4,
  max: 6,
  participants: [{ initial: "Anna", isHost: true }, { initial: "Minho" }, { initial: "Jules" }],
  host: { firstName: "Anna", nationality: "US", ageGroup: "30s", gender: "female", snsVerified: true },
  womenOnly: true,
  benefit: "Free side dish",
  mainLanguage: "EN",
};

function Gallery() {
  const t = useTranslations();
  const toast = useToast();
  const [clicks, setClicks] = React.useState(0);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [chips, setChips] = React.useState<string[]>(["tonight"]);
  const [screen, setScreen] = React.useState<ScreenStatus>("ready");
  const [liveJoined, setLiveJoined] = React.useState(3);

  return (
    <main className="px-4 pb-32">
      <h1 className="pt-6 text-title-lg">UI components</h1>

      <Section title="Button">
        <Button
          data-testid="slow-button"
          onClick={async () => {
            setClicks((n) => n + 1);
            await wait(800);
          }}
        >
          Join this table
        </Button>
        <p className="text-body-sm text-muted-foreground" data-testid="click-count">
          Handler calls: {clicks}
        </p>
        <Button variant="secondary">Join this table</Button>
        <Button variant="quiet">See details</Button>
        <Button variant="destructive">Leave this table</Button>
        <Button pending>Host a table</Button>
        <Button disabled>Table is full</Button>
      </Section>

      <Section title="TableMeter">
        <div data-testid="meter-open">
          <TableMeter
            joined={3}
            min={4}
            max={6}
            participants={[{ initial: "Anna", isHost: true }, { initial: "Minho" }, { initial: "Jules" }]}
          />
        </div>
        <div data-testid="meter-confirmed">
          <TableMeter joined={4} min={4} max={6} participants={[{ initial: "A", isHost: true }, { initial: "M" }]} />
        </div>
        <div data-testid="meter-detail">
          <TableMeter joined={2} min={3} max={6} group="tour" size="detail" participants={[{ initial: "S", isHost: true }]} />
        </div>
        <div data-testid="meter-wide">
          <TableMeter joined={9} min={4} max={20} />
        </div>
        <div data-testid="meter-live" className="flex flex-col gap-2">
          <TableMeter joined={liveJoined} min={4} max={6} />
          <Button
            variant="secondary"
            size="sm"
            offlineSafe
            onClick={() => setLiveJoined((n) => (n >= 6 ? 1 : n + 1))}
          >
            Add a seat
          </Button>
        </div>
      </Section>

      <Section title="SlotCard">
        <div data-testid="card-hotel">
          <SlotCard
            slot={SAMPLE_CARD}
            now={CARD_NOW}
            action={
              <Button variant="secondary" className="w-full" offlineSafe onClick={() => toast.show({ message: "Join tapped" })}>
                Join this table
              </Button>
            }
          />
        </div>
        <div data-testid="card-area">
          <SlotCard
            slot={{
              ...SAMPLE_CARD,
              id: "00000000-0000-4000-c000-00000000d002",
              startTime: "2026-12-21T11:00:00Z",
              status: "confirmed",
              title: "Chimaek after work",
              walkMinutes: null,
              womenOnly: false,
              benefit: null,
              joined: 4,
              venueSource: "curated",
              host: { firstName: "Min", nationality: "KR", ageGroup: "20s", gender: "male", verifiedVisits: 4 },
            }}
            now={CARD_NOW}
          />
        </div>
        <div data-testid="card-flagged">
          <SlotCard
            slot={{
              ...SAMPLE_CARD,
              id: "00000000-0000-4000-c000-00000000d003",
              startTime: "2026-12-23T10:00:00Z",
              status: "full",
              title: "Late dinner",
              venue: null,
              walkMinutes: null,
              joined: 6,
              womenOnly: false,
              mainLanguage: null,
            }}
            now={CARD_NOW}
          />
        </div>
      </Section>

      <Section title="Profile and badges">
        <div data-testid="profile-host" className="flex flex-wrap items-center gap-2">
          <ProfileChip firstName="Anna" nationality="US" ageGroup="30s" gender="female" verifiedVisits={4} />
          <TrustBadge kind="account" />
          <TrustBadge kind="id" />
          <TrustBadge kind="unverified" />
        </div>
        <div data-testid="profile-minimal">
          <ProfileChip firstName="Min" nationality="KR" ageGroup="50s+" gender="undisclosed" />
        </div>
        <div className="flex flex-wrap gap-2" data-testid="badge-tags">
          <VenueBadge source="partner" />
          <VenueBadge source="curated" />
          <VenueBadge source="public" />
          <WomenOnlyTag />
        </div>
      </Section>

      <Section title="StatusPill">
        <div className="flex flex-wrap gap-2">
          <StatusPill status="open" needed={2} />
          <StatusPill status="confirmed" />
          <StatusPill status="full" />
          <StatusPill status="cancelled" />
        </div>
      </Section>

      <Section title="FilterChips">
        <FilterChips
          label="Filters"
          options={[
            { value: "tonight", label: "Tonight" },
            { value: "partner", label: "Partner places only" },
            { value: "women", label: "Women only" },
            { value: "english", label: "English" },
          ]}
          selected={chips}
          onToggle={(value) =>
            setChips((list) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]))
          }
        />
      </Section>

      <Section title="BottomSheet">
        <Button variant="secondary" data-testid="open-sheet" onClick={() => setSheetOpen(true)}>
          Open sheet
        </Button>
        <BottomSheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          title="Leave this table?"
          description="Leaving now counts as a late cancellation and lowers your reliability score."
          footer={
            <Button variant="destructive" className="w-full" onClick={() => setSheetOpen(false)}>
              Leave this table
            </Button>
          }
        >
          {Array.from({ length: 12 }, (_, i) => (
            <p key={i} className="py-2 text-body">
              Line {i + 1}
            </p>
          ))}
        </BottomSheet>
      </Section>

      <Section title="Toast">
        <Button variant="secondary" data-testid="toast-success" onClick={() => toast.show({ message: "Joined this table" })}>
          Show success toast
        </Button>
        <Button
          variant="secondary"
          data-testid="toast-error"
          onClick={() => toast.show({ message: t("errors.rpc.SLOT_FULL"), tone: "error" })}
        >
          Show error toast
        </Button>
      </Section>

      <Section title="EmptyState">
        <EmptyState
          icon={Inbox}
          title="No tables here yet."
          description="Be the first to host one for tonight."
          action={<Button>Host a table</Button>}
        />
      </Section>

      <Section title="Skeleton">
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-24 w-full rounded-card" />
      </Section>

      <Section title="ScreenState">
        <FilterChips
          label="Screen state"
          options={(["loading", "ready", "empty", "error", "signedOut"] as const).map((s) => ({ value: s, label: s }))}
          selected={[screen]}
          onToggle={(value) => setScreen(value as ScreenStatus)}
        />
        <ScreenState
          status={screen}
          empty={<EmptyState icon={Inbox} title="No tables here yet." />}
          signedOut={<EmptyState icon={Inbox} title="Sign in to see your tables." action={<Button>Sign in</Button>} />}
          onRetry={() => wait(500)}
        >
          <p className="text-body">Content</p>
        </ScreenState>
      </Section>
    </main>
  );
}

// 토스트는 앱 셸(layout)의 ToastProvider를 쓴다.
export function UiGallery() {
  return <Gallery />;
}
