"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BatchImport, BookingForm } from "@/components/booking";
import { Guard } from "@/components/console-shell";
import { Card, PageHeader, Tabs } from "@/components/ui";

export default function NewShipment() {
  const router = useRouter();
  const [tab, setTab] = useState<"single" | "batch">("single");
  return (
    <Guard perm="shipments.create" what="booking shipments">
      <PageHeader eyebrow="Shipments" title="Book a shipment" description="Book for a customer account — prices come from the account's rate card and every booking is validated before it's accepted." />
      <Tabs value={tab} onChange={setTab} items={[{ value: "single", label: "Single shipment" }, { value: "batch", label: "Batch upload (CSV)" }]} className="mb-4 w-fit" />
      <Card className="p-5">{tab === "single" ? <BookingForm source="Customer service" onDone={(id) => router.push(`/console/shipments/${id}`)} /> : <BatchImport onDone={() => undefined} />}</Card>
    </Guard>
  );
}
