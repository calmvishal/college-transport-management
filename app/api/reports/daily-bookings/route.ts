import { NextResponse } from "next/server";
import PDFDocument from "pdfkit";
import { requireRole } from "@/lib/apiAuth";
import { getMonthlyReportBundle } from "@/lib/repository";

export async function GET(req: Request) {
  const session = await requireRole(["incharge"]);

  if (session instanceof NextResponse) {
    return session;
  }

  const { searchParams } = new URL(req.url);
  const date = searchParams.get("date");

  // Validate date
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json(
      { error: "?date=yyyy-MM-dd is required." },
      { status: 400 },
    );
  }

  // Fetch required data
  const {
    vehicles: allVehicles,
    students: allStudents,
    bookings: allBookings,
  } = await getMonthlyReportBundle();

  // Only show data belonging to this Incharge's route
  const vehicles = allVehicles.filter((v) => v.route === session.user.route);

  const students = allStudents.filter((s) => s.route === session.user.route);

  const routeVehicleIds = new Set(vehicles.map((v) => v.vehicleId));

  const routeStudentIds = new Set(students.map((s) => s.studentId));

  // Get bookings for selected date
  const bookings = allBookings.filter(
    (b) =>
      b.travelDate === date &&
      b.bookingStatus === "Booked" &&
      routeStudentIds.has(b.studentId),
  );

  // -----------------------------
  // PDF
  // -----------------------------

  const doc = new PDFDocument({
    size: "A4",
    margin: 40,
  });

  const chunks: Uint8Array[] = [];

  doc.on("data", (chunk) => {
    chunks.push(new Uint8Array(chunk));
  });

  const pdfPromise = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => {
      resolve(Buffer.concat(chunks));
    });

    doc.on("error", reject);
  });

  // Helpers
  const getStudent = (studentId: string) =>
    students.find((s) => s.studentId === studentId);

  const getVehicleNumber = (vehicleId: string) =>
    vehicles.find(
      (v) => v.vehicleId === vehicleId || v.vehicleNumber === vehicleId,
    )?.vehicleNumber ?? vehicleId;

  const formatDate = (value: string) => {
    const [year, month, day] = value.split("-");
    return `${day}-${month}-${year}`;
  };

  // -----------------------------
  // HEADER
  // -----------------------------

  doc.fontSize(18).font("Helvetica-Bold").text("COLLEGE TRANSPORT", {
    align: "center",
  });

  doc.moveDown(0.3).fontSize(14).text("DAILY BOOKING REPORT", {
    align: "center",
  });

  doc
    .moveDown(0.4)
    .fontSize(10)
    .font("Helvetica")
    .text(`Date: ${formatDate(date)}`, {
      align: "center",
    });

  doc.moveDown(1);

  // -----------------------------
  // SUMMARY
  // -----------------------------

  doc.fontSize(11).font("Helvetica-Bold").text("BOOKING SUMMARY");

  doc.moveDown(0.3);

  doc
    .fontSize(10)
    .font("Helvetica")
    .text(`Route: ${session.user.route}`)
    .text(`Total Bookings: ${bookings.length}`);

  doc.moveDown(1);

  // -----------------------------
  // VEHICLE-WISE BOOKINGS
  // -----------------------------

  const bookingsByVehicle = new Map<string, typeof bookings>();

  for (const booking of bookings) {
    const student = getStudent(booking.studentId);

    if (!student) continue;

    const vehicleRef = booking.defaultVehicleId;

    const matchingVehicle = vehicles.find(
      (v) => v.vehicleId === vehicleRef || v.vehicleNumber === vehicleRef,
    );

    if (!matchingVehicle) continue;

    const vehicleKey = matchingVehicle.vehicleId;

    if (!bookingsByVehicle.has(vehicleKey)) {
      bookingsByVehicle.set(vehicleKey, []);
    }

    bookingsByVehicle.get(vehicleKey)!.push(booking);
  }

  const sortedVehicles = Array.from(bookingsByVehicle.entries()).sort(
    ([vehicleA], [vehicleB]) => {
      const vehicleNumberA =
        vehicles.find((v) => v.vehicleId === vehicleA)?.vehicleNumber ??
        vehicleA;

      const vehicleNumberB =
        vehicles.find((v) => v.vehicleId === vehicleB)?.vehicleNumber ??
        vehicleB;

      return vehicleNumberA.localeCompare(vehicleNumberB);
    },
  );

  // -----------------------------
  // TABLE SETTINGS
  // -----------------------------

  const tableLeft = 40;

  const colSno = 45;
  const colStudentId = 85;
  const colStudentName = 170;
  const colVehicle = 370;

  const studentIdWidth = 80;
  const studentNameWidth = 190;
  const vehicleWidth = 140;

  const pageBottom = 750;

  // Draw table header
  function drawTableHeader() {
    const headerY = doc.y;

    doc.font("Helvetica-Bold").fontSize(9).text("S.No.", colSno, headerY, {
      width: 35,
      lineBreak: false,
    });

    doc.text("Student ID", colStudentId, headerY, {
      width: studentIdWidth,
      lineBreak: false,
    });

    doc.text("Student Name", colStudentName, headerY, {
      width: studentNameWidth,
      lineBreak: false,
    });

    doc.text("Vehicle", colVehicle, headerY, {
      width: vehicleWidth,
      lineBreak: false,
    });

    doc
      .moveTo(tableLeft, headerY + 15)
      .lineTo(555, headerY + 15)
      .stroke();

    doc.y = headerY + 22;
  }

  // Draw one table row
  function drawTableRow(
    index: number,
    student: {
      studentId: string;
      name: string;
    },
    vehicleNumber: string,
  ) {
    const rowY = doc.y;

    doc
      .font("Helvetica")
      .fontSize(9)
      .text(String(index + 1), colSno, rowY, {
        width: 35,
        lineBreak: false,
      });

    doc.text(student.studentId, colStudentId, rowY, {
      width: studentIdWidth,
      lineBreak: false,
    });

    doc.text(student.name, colStudentName, rowY, {
      width: studentNameWidth,
      lineBreak: false,
    });

    doc.text(vehicleNumber, colVehicle, rowY, {
      width: vehicleWidth,
      lineBreak: false,
    });

    doc
      .moveTo(tableLeft, rowY + 15)
      .lineTo(555, rowY + 15)
      .stroke();

    doc.y = rowY + 21;
  }

  // -----------------------------
  // DRAW VEHICLES
  // -----------------------------

  for (const [vehicleId, vehicleBookings] of sortedVehicles) {
    const vehicle = vehicles.find((v) => v.vehicleId === vehicleId);

    if (!vehicle) continue;

    const vehicleNumber = vehicle.vehicleNumber;

    // Check whether vehicle heading + first rows need a new page
    if (doc.y > pageBottom - 70) {
      doc.addPage();
    }

    // Vehicle heading
    doc
      .font("Helvetica-Bold")
      .fontSize(12)
      .text(`Vehicle: ${vehicleNumber}`, tableLeft, doc.y, {
        width: 515,
        lineBreak: false,
      });

    doc.moveDown(0.2);

    doc
      .font("Helvetica")
      .fontSize(10)
      .text(`Total Bookings: ${vehicleBookings.length}`, {
        width: 515,
        lineBreak: false,
      });

    doc.moveDown(0.6);

    drawTableHeader();

    vehicleBookings.forEach((booking, index) => {
      const student = getStudent(booking.studentId);

      if (!student) return;

      // New page if there is not enough space
      if (doc.y > pageBottom) {
        doc.addPage();

        doc
          .font("Helvetica-Bold")
          .fontSize(10)
          .text(`Vehicle: ${vehicleNumber} — Continued`, tableLeft, doc.y, {
            width: 515,
            lineBreak: false,
          });

        doc.moveDown(0.5);

        drawTableHeader();
      }

      drawTableRow(index, student, vehicleNumber);
    });

    doc.moveDown(0.8);

    doc.moveTo(tableLeft, doc.y).lineTo(555, doc.y).stroke();

    doc.moveDown(0.8);
  }

  // -----------------------------
  // NO BOOKINGS
  // -----------------------------

  if (bookings.length === 0) {
    doc
      .fontSize(11)
      .font("Helvetica-Bold")
      .text("No bookings found for this date.", {
        align: "center",
      });
  }

  // Footer
  doc
    .fontSize(8)
    .font("Helvetica")
    .text(
      `Generated on ${new Date().toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
      })}`,
      40,
      800,
      {
        align: "center",
        width: 515,
      },
    );

  doc.end();

  const pdfBuffer = await pdfPromise;

  return new NextResponse(pdfBuffer as unknown as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="daily-bookings-${date}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
