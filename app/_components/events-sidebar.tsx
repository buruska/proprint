"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";

import styles from "@/app/rendezvenyek/page.module.css";

type EventItem = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  address: string;
  description: string;
  imageUrl: string;
  website: string;
};

function formatEventDate(value: string) {
  const date = new Date(`${value}T00:00:00`);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("hu-HU", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}

function formatEventDateRange(startDate: string, endDate: string, startTime: string, endTime: string) {
  const formattedStartDate = formatEventDate(startDate);
  const formattedEndDate = formatEventDate(endDate);

  if (startDate === endDate) {
    const timeRange = startTime && endTime
      ? ` (${startTime}–${endTime})`
      : startTime
        ? ` (kezdés: ${startTime})`
        : endTime
          ? ` (zárás: ${endTime})`
          : "";

    return `${formattedStartDate}${timeRange}`;
  }

  return `${formattedStartDate}${startTime ? ` ${startTime}` : ""} - ${formattedEndDate}${endTime ? ` ${endTime}` : ""}`;
}

function normalizeSearchText(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("hu-HU");
}

export function EventsSidebar({ events }: { events: EventItem[] }) {
  const [query, setQuery] = useState("");
  const [selectedEvent, setSelectedEvent] = useState<EventItem | null>(null);
  const filteredEvents = useMemo(() => {
    const normalizedQuery = normalizeSearchText(query.trim());

    if (!normalizedQuery) {
      return events;
    }

    return events.filter((event) =>
      normalizeSearchText(`${event.name} ${event.address} ${event.description}`).includes(normalizedQuery),
    );
  }, [events, query]);

  useEffect(() => {
    if (!selectedEvent) {
      return undefined;
    }

    const originalOverflow = document.body.style.overflow;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedEvent(null);
      }
    };

    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = originalOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [selectedEvent]);

  return (
    <aside className={styles.locationCard}>
      <div className={styles.eventsBlock}>
        <h3 className={styles.eventsTitle}>Közelgő rendezvények</h3>
        <label className={styles.searchLabel}>
          <span className={styles.visuallyHidden}>Rendezvény keresése</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Keresés név, cím vagy leírás alapján"
            className={styles.searchInput}
          />
        </label>
        {events.length === 0 ? (
          <p className={styles.emptyEvents}>
            A közelgő rendezvényekről itt lehet majd tájékozódni.
          </p>
        ) : filteredEvents.length === 0 ? (
          <p className={styles.emptyEvents}>Nincs a keresésnek megfelelő rendezvény.</p>
        ) : (
          <ul className={styles.eventsList}>
            {filteredEvents.map((event) => (
              <li key={event.id} className={styles.eventItem}>
                <button
                  type="button"
                  className={styles.eventSelectButton}
                  onClick={() => setSelectedEvent(event)}
                >
                  <span className={styles.eventName}>
                    {event.name}
                  </span>
                  <span className={styles.eventDate}>
                    {formatEventDateRange(event.startDate, event.endDate, event.startTime, event.endTime)}
                  </span>
                  {event.imageUrl ? (
                    <Image
                      src={event.imageUrl}
                      alt={`${event.name} képe`}
                      width={640}
                      height={360}
                      unoptimized
                      className={styles.eventImage}
                    />
                  ) : null}
                  {event.description ? <span className={styles.eventDescription}>{event.description}</span> : null}
                </button>
                {event.website ? (
                  <a href={event.website} target="_blank" rel="noreferrer" className={styles.eventWebsiteLink}>
                    {event.website}
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      {selectedEvent ? (
        <div className={styles.eventModalBackdrop} onClick={() => setSelectedEvent(null)}>
          <section
            className={styles.eventModal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="selected-event-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className={styles.eventModalHeader}>
              <h2 id="selected-event-title" className={styles.eventModalTitle}>{selectedEvent.name}</h2>
              <button
                type="button"
                className={styles.eventModalClose}
                onClick={() => setSelectedEvent(null)}
                aria-label="Rendezvény adatainak bezárása"
                autoFocus
              >
                Bezárás
              </button>
            </div>
            <p className={styles.eventModalDate}>
              {formatEventDateRange(
                selectedEvent.startDate,
                selectedEvent.endDate,
                selectedEvent.startTime,
                selectedEvent.endTime,
              )}
            </p>
            <p className={styles.eventModalAddress}>{selectedEvent.address}</p>
            {selectedEvent.imageUrl ? (
              <Image
                src={selectedEvent.imageUrl}
                alt={`${selectedEvent.name} képe`}
                width={960}
                height={540}
                unoptimized
                className={styles.eventModalImage}
              />
            ) : null}
            {selectedEvent.description ? (
              <p className={styles.eventModalDescription}>{selectedEvent.description}</p>
            ) : null}
            {selectedEvent.website ? (
              <a
                href={selectedEvent.website}
                target="_blank"
                rel="noreferrer"
                className={styles.eventWebsiteLink}
              >
                {selectedEvent.website}
              </a>
            ) : null}
          </section>
        </div>
      ) : null}
    </aside>
  );
}
