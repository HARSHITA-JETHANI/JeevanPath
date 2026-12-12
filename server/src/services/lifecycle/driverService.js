// What the driver dashboard shows. Patient name/phone are only given AFTER the driver accepts (privacy):
// a pending request shows the emergency type, patient count and pickup point only.

import { ACTOR_TYPES, HOSPITAL_ASSIGNMENT_STATUS } from '../../config/constants.js';
import { getCategoryRequirements } from '../../config/emergencyCategories.js';
import { EMERGENCY_STATUS, EMERGENCY_STATUS_LABELS } from '../../config/emergencyStatus.js';
import { Ambulance, Emergency, Hospital } from '../../models/index.js';
import { fromGeoPoint } from '../../utils/geoPoint.js';
import { getAllowedNextStatuses } from '../timeline/index.js';
import { ACTIVE_MISSION_STATUSES, DRIVER_PROGRESS_STATUSES } from './dispatchService.js';
import { ACTIVE_ASSIGNMENT_STATUSES, HOSPITAL_SELECTION_STATUSES } from './hospitalService.js';
import { etaTargetFor, publicEta } from './locationService.js';

function emergencyBasics(emergency) {
  return {
    emergencyId: String(emergency._id),
    publicId: emergency.publicId,
    status: emergency.status,
    statusLabel: EMERGENCY_STATUS_LABELS[emergency.status] ?? emergency.status,
    category: emergency.category,
    categoryLabel: getCategoryRequirements(emergency.category)?.label ?? emergency.category,
    patientCount: emergency.patientCount,
    additionalInfo: emergency.additionalInfo,
    pickup: { ...fromGeoPoint(emergency.pickup.location), address: emergency.pickup.address },
  };
}

/** The hospital part of a mission: the current/last choice, and whether the driver may choose now. */
async function hospitalPart(mission) {
  const assignment = mission.hospitalAssignment;
  const hospital = assignment ? await Hospital.findById(assignment.hospital).select('name address phone location').lean() : null;
  return {
    hospitalAssignment: assignment && {
      hospitalId: String(assignment.hospital),
      name: hospital?.name ?? 'Hospital',
      address: hospital?.address ?? '',
      phone: hospital?.phone ?? '',
      location: hospital ? fromGeoPoint(hospital.location) : null,
      status: assignment.status,
      bedType: assignment.bedType,
      requestedAt: assignment.requestedAt,
      rejectionReason: assignment.rejectionReason,
    },
    rejectedHospitalCount: mission.rejectedHospitals?.length ?? 0,
    canChooseHospital:
      HOSPITAL_SELECTION_STATUSES.includes(mission.status) && !ACTIVE_ASSIGNMENT_STATUSES.includes(assignment?.status),
  };
}

export async function getDriverDashboard(driverUser) {
  const [ambulance, pending, mission] = await Promise.all([
    Ambulance.findOne({ driver: driverUser._id }).lean(),
    Emergency.findOne({ status: EMERGENCY_STATUS.AMBULANCE_REQUESTED, 'currentRequest.driver': driverUser._id }).lean(),
    Emergency.findOne({ driver: driverUser._id, status: { $in: ACTIVE_MISSION_STATUSES } }).lean(),
  ]);

  return {
    serverNow: new Date().toISOString(),
    ambulance: ambulance && {
      id: String(ambulance._id),
      registrationNumber: ambulance.registrationNumber,
      vehicleLevel: ambulance.vehicleLevel,
      operatorName: ambulance.operatorName,
      status: ambulance.status,
      location: fromGeoPoint(ambulance.location),
      lastLocationAt: ambulance.lastLocationAt,
      locationSource: ambulance.locationSource,
    },
    request: pending && {
      ...emergencyBasics(pending),
      rank: pending.currentRequest.rank,
      etaMinutes: pending.currentRequest.etaSeconds == null ? null : Math.ceil(pending.currentRequest.etaSeconds / 60),
      requestedAt: pending.currentRequest.requestedAt,
      expiresAt: pending.currentRequest.expiresAt,
    },
    mission: mission && {
      ...emergencyBasics(mission),
      patientName: mission.patientName,
      patientPhone: mission.phone,
      ...(await hospitalPart(mission)),
      eta: publicEta(mission.eta, etaTargetFor(mission.status)),
      // Leaving for the hospital needs an acknowledged hospital (the status rules also enforce this), so hide it until then.
      nextSteps: getAllowedNextStatuses(mission.status, ACTOR_TYPES.DRIVER)
        .filter((status) => DRIVER_PROGRESS_STATUSES.includes(status))
        .filter(
          (status) =>
            status !== EMERGENCY_STATUS.EN_ROUTE_TO_HOSPITAL ||
            mission.hospitalAssignment?.status === HOSPITAL_ASSIGNMENT_STATUS.ACKNOWLEDGED,
        )
        .map((status) => ({ status, label: EMERGENCY_STATUS_LABELS[status] ?? status })),
    },
  };
}
