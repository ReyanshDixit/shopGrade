import { expect, it } from "vitest";
import { readDemoDeliveryWindow } from "@/lib/domain/demo-order";

it("reads only a valid stored demo estimate and not arbitrary event metadata", () => {
  expect(readDemoDeliveryWindow([
    { type: "order.created", metadata: { etaFrom: "2027-01-01", etaTo: "2027-01-02" } },
    { type: "demo.order_placed", metadata: { etaFrom: "2027-01-03", etaTo: "2027-01-04", private: true } },
  ])).toEqual({ etaFrom: "2027-01-03", etaTo: "2027-01-04" });
});

it.each([
  undefined, null, [], {},
  { etaFrom: "2027-02-30", etaTo: "2027-03-03" },
  { etaFrom: "2027-01-03", etaTo: "2027-01-02" },
  { etaFrom: "tomorrow", etaTo: "soon" },
])("abstains from an invalid stored estimate: %j", (metadata) => {
  expect(readDemoDeliveryWindow([{ type: "demo.order_placed", metadata }])).toBeNull();
});
