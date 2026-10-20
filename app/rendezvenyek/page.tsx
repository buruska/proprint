import type { Metadata } from "next";

import { EventsSidebar } from "@/app/_components/events-sidebar";
import { HandmadeMap } from "@/app/_components/handmade-map";
import { getHandmadeEvents } from "@/lib/handmade-events";

import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "Rendezvények",
};

export const dynamic = "force-dynamic";

export default async function EventsPage() {
  const events = await getHandmadeEvents();

  return (
    <section className="section">
      <div className="shell page-intro">
        <div className={`editorial-panel ${styles.mapPanel}`}>
          <div className={styles.mapFrameWrap}>
            <HandmadeMap
              events={events.map((event) => ({
                id: event.id,
                name: event.name,
                coordinates: event.coordinates,
              }))}
            />
          </div>

          <EventsSidebar events={events} />
        </div>
      </div>
    </section>
  );
}
