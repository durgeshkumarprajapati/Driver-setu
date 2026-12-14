-- Booking: chosen customer vehicle (with a snapshot) and the customer's preferred payment method.
ALTER TABLE "Booking" ADD COLUMN "vehicleId" TEXT;
ALTER TABLE "Booking" ADD COLUMN "vehicleMakeModel" TEXT;
ALTER TABLE "Booking" ADD COLUMN "vehicleRegistration" TEXT;
ALTER TABLE "Booking" ADD COLUMN "vehicleTransmission" "VehicleTransmission";
ALTER TABLE "Booking" ADD COLUMN "preferredPaymentMethod" TEXT;

ALTER TABLE "Booking" ADD CONSTRAINT "Booking_vehicleId_fkey"
  FOREIGN KEY ("vehicleId") REFERENCES "CustomerVehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_preferredPaymentMethod_check"
  CHECK ("preferredPaymentMethod" IS NULL OR "preferredPaymentMethod" IN ('ONLINE', 'CASH'));

CREATE INDEX "Booking_vehicleId_idx" ON "Booking"("vehicleId");
