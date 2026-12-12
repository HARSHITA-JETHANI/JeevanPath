// What the hospital dashboard shows. Patient name/phone are only given AFTER the hospital acknowledges (privacy):
// an incoming request shows the emergency type, patient count, notes and the ambulance/driver.

import { ETA_TARGET, HOSPITAL_ASSIGNMENT_STATUS as H, VEHICLE_LEVEL_LABELS } from '../../config/constants.js';
import { getCategoryRequirements } from '../../config/emergencyCategories.js';
import { EMERGENCY_STATUS as S, EMERGENCY_STATUS_LABELS, TERMINAL_STATUSES } from '../../config/emergencyStatus.js';
import { Ambulance, Emergency, Hospital, User } from '../../models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { fromGeoPoint } from '../../utils/geoPoint.js';
import { haversineMeters } from '../routing/geo.js';
import { etaTargetFor, publicEta } from './locationService.js';

const RECENT_LIMIT = 5;

function hospitalSummary(hospital) {
  return {
    id: String(hospital._id),
    name: hospital.name,
    address: hospital.address,
    location: fromGeoPoint(hospital.location),
    acceptingEmergencies: hospital.acceptingEmergencies,
    beds: hospital.beds,
    capacityUpdatedAt: hospital.capacityUpdatedAt,
  };
}

async function caseView(emergency, hospital) {
  const assignment = emergency.hospitalAssignment;
  const [ambulance, driver] = await Promise.all([
    emergency.ambulance ? Ambulance.findById(emergency.ambulance).lean() : null,
    emergency.driver ? User.findById(emergency.driver).select('name phone').lean() : null,
  ]);
  const ambulanceLocation = ambulance ? fromGeoPoint(ambulance.location) : null;
  const acknowledged = assignment.status === H.ACKNOWLEDGED || assignment.status === H.COMPLETED;

  return {
    emergencyId: String(emergency._id),
    publicId: emergency.publicId,
    status: emergency.status,
    statusLabel: EMERGENCY_STATUS_LABELS[emergency.status] ?? emergency.status,
    category: emergency.category,
    categoryLabel: getCategoryRequirements(emergency.category)?.label ?? emergency.category,
    patientCount: emergency.patientCount,
    additionalInfo: emergency.additionalInfo,
    assignmentStatus: assignment.status,
    bedType: assignment.bedType,
    requestedAt: assignment.requestedAt,
    respondedAt: assignment.respondedAt,
    patientName: acknowledged ? emergency.patientName : null,
    patientPhone: acknowledged ? emergency.phone : null,
    ambulance: ambulance && {
      registrationNumber: ambulance.registrationNumber,
      vehicleLevel: ambulance.vehicleLevel,
      vehicleLevelLabel: VEHICLE_LEVEL_LABELS[ambulance.vehicleLevel] ?? ambulance.vehicleLevel,
      location: ambulanceLocation,
      lastLocationAt: ambulance.lastLocationAt,
      locationSource: ambulance.locationSource,
      // Straight-line distance (labelled in the UI); the road ETA is in eta below.
      straightLineKm: ambulanceLocation
        ? Math.round(haversineMeters(ambulanceLocation, fromGeoPoint(hospital.location)) / 100) / 10
        : null,
    },
    driver: driver && { name: driver.name, phone: driver.phone },
    // Live road ETA to this hospital once the patient is on board (from the driver's location updates).
    eta: etaTargetFor(emergency.status) === ETA_TARGET.HOSPITAL ? publicEta(emergency.eta, ETA_TARGET.HOSPITAL) : null,
    canComplete: emergency.status === S.AT_HOSPITAL && assignment.status === H.ACKNOWLEDGED,
    updatedAt: emergency.updatedAt,
  };
}

export async function getHospitalDashboard(staffUser) {
  const hospital = await Hospital.findById(staffUser.hospital).lean();
  if (!hospital) throw new ApiError(404, 'NOT_FOUND', 'No hospital is linked to this account');

  const mine = { 'hospitalAssignment.hospital': hospital._id };
  const [open, recent] = await Promise.all([
    Emergency.find({
      ...mine,
      'hospitalAssignment.status': { $in: [H.AWAITING_ACK, H.ACKNOWLEDGED] },
      status: { $nin: [...TERMINAL_STATUSES] },
    })
      .sort({ 'hospitalAssignment.requestedAt': 1 })
      .lean(),
    Emergency.find({ ...mine, status: { $in: [...TERMINAL_STATUSES] } })
      .sort({ updatedAt: -1 })
      .limit(RECENT_LIMIT)
      .lean(),
  ]);

  const views = await Promise.all(open.map((e) => caseView(e, hospital)));
  return {
    serverNow: new Date().toISOString(),
    hospital: hospitalSummary(hospital),
    incoming: views.filter((v) => v.assignmentStatus === H.AWAITING_ACK),
    active: views.filter((v) => v.assignmentStatus === H.ACKNOWLEDGED),
    recent: recent.map((e) => ({
      publicId: e.publicId,
      status: e.status,
      statusLabel: EMERGENCY_STATUS_LABELS[e.status] ?? e.status,
      categoryLabel: getCategoryRequirements(e.category)?.label ?? e.category,
      patientCount: e.patientCount,
      updatedAt: e.updatedAt,
    })),
  };
}
