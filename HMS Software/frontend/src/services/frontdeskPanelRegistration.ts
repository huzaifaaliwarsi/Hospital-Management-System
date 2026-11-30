import { createPatient, type PanelPatientSearchResult } from './patientRegistryService';
import type { PatientFormData } from '../types/patient';

type IntakeDetails = Pick<PatientFormData, 'fullName' | 'fatherGuardianName' | 'dateOfBirth' | 'age' | 'gender' | 'primaryPhone' | 'panelId' | 'panelMemberId'> & Partial<PatientFormData>;

/** Use the same registry creation and duplicate checks as the admin patient form. */
export async function registerFrontdeskPanelPatient(details: IntakeDetails): Promise<PanelPatientSearchResult> {
  const result = await createPatient({
    guardianRelation: 'Father', guardianCnic: '', ageIsEstimated: true,
    cnic: '', passportNumber: '', alternatePhone: '', email: '',
    addressLine1: '', addressLine2: '', city: 'Karachi', province: 'Sindh', country: 'Pakistan',
    bloodGroup: 'Unknown', panelName: '', emergencyContactName: '',
    emergencyContactRelation: '', emergencyContactPhone: '',
    ...details, payerType: 'Corporate / Panel', status: 'ACTIVE',
  }, null);
  if (!result.success || !result.patient) throw new Error(result.error || 'Failed to register panel patient.');
  const p = result.patient;
  return {
    id: p.id, mrNumber: p.mrNumber, fullName: p.fullName,
    panelId: p.panelId || details.panelId, panelName: p.panelName || '', panelMemberId: p.panelMemberId,
    status: p.status, phone: p.primaryPhone, cnicOrPassport: p.cnic || p.passportNumber,
    guardianName: p.fatherGuardianName, guardianCnic: p.guardianCnic,
    guardianRelation: p.guardianRelation, dob: p.dateOfBirth, gender: p.gender,
    addressLine1: p.addressLine1,
  };
}
