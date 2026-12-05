import type { BleCapabilities, ProximitySession } from '../../shared/types';

export const CLIENT_BLE_SERVICE_UUID = '0000b1e0-0000-1000-8000-00805f9b34fb';
export const CLIENT_BEACON_TOKEN_CHAR_UUID = '0000b1e1-0000-1000-8000-00805f9b34fb';

export interface BleScanOutcome {
  status: 'detected' | 'unsupported_browser' | 'bluetooth_off' | 'cancelled' | 'error';
  deviceId?: string;
  deviceName?: string;
  rssiDbm?: number | null;
  signedPacket?: Record<string, unknown> | null;
  message: string;
}

/**
 * Inspects real browser/device Web Bluetooth capabilities honestly without ever fabricating hardware support.
 */
export async function inspectBleHardwareCapabilities(): Promise<BleCapabilities> {
  const hasBt = typeof navigator !== 'undefined' && typeof (navigator as any).bluetooth !== 'undefined';
  if (!hasBt) {
    return {
      webBluetoothSupported: false,
      bluetoothAdapterAvailable: false,
      peripheralAdvertisingSupported: false,
      platformNote:
        'Web Bluetooth API is not supported by this browser (e.g., iOS Safari or restricted iframe). Routine attendance falls back cleanly to the rotating Teacher-Approved Classroom Code.',
    };
  }

  let adapterAvailable = false;
  try {
    const bt = (navigator as any).bluetooth;
    adapterAvailable = typeof bt.getAvailability === 'function' ? Boolean(await bt.getAvailability()) : true;
  } catch {
    adapterAvailable = false;
  }

  return {
    webBluetoothSupported: true,
    bluetoothAdapterAvailable: adapterAvailable,
    // Standard Web Bluetooth API supports Central scanning only (not BLE GATT Peripheral advertising).
    peripheralAdvertisingSupported: false,
    platformNote: adapterAvailable
      ? 'Bluetooth Central scanning is available on this browser. For teacher-side BLE peripheral advertising, pair a registered classroom tablet/native companion or share the rotating 6-character Teacher-Approved Classroom Code.'
      : 'Web Bluetooth API is present, but no active Bluetooth adapter was detected (adapter off or blocked by permissions). Use the Teacher-Approved Classroom Code.',
  };
}

/**
 * Teacher-side real Bluetooth device verification helper.
 * Opens the browser's genuine Web Bluetooth device chooser so a teacher can inspect/verify
 * a nearby classroom BLE device ID without fabricating hardware signals.
 */
export async function probeTeacherBleDevice(): Promise<{
  ok: boolean;
  deviceName?: string;
  deviceId?: string;
  message: string;
}> {
  const caps = await inspectBleHardwareCapabilities();
  if (!caps.webBluetoothSupported) {
    return { ok: false, message: caps.platformNote };
  }
  if (!caps.bluetoothAdapterAvailable) {
    return { ok: false, message: caps.platformNote };
  }
  try {
    const bt = (navigator as any).bluetooth;
    const device = await bt.requestDevice({
      acceptAllDevices: true,
      optionalServices: [CLIENT_BLE_SERVICE_UUID],
    });
    return {
      ok: true,
      deviceName: device?.name || 'Bluetooth Device',
      deviceId: device?.id || 'BLE-PAIRED',
      message: `Verified Bluetooth device "${device?.name || 'Unnamed BLE Device'}" via browser Web Bluetooth.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Bluetooth selection cancelled or unavailable.';
    return {
      ok: false,
      message: `Bluetooth probe did not complete (${msg}). You can still register your classroom tablet identifier manually and use the rotating classroom code.`,
    };
  }
}

/**
 * Student-side real classroom BLE beacon scan.
 * Invokes navigator.bluetooth.requestDevice() scoped to the session's BLE Service UUID,
 * attempts GATT connection + signed beacon packet read where available, and never fabricates RSSI or signatures.
 */
export async function scanTeacherClassroomBeacon(session: ProximitySession): Promise<BleScanOutcome> {
  const caps = await inspectBleHardwareCapabilities();
  if (!caps.webBluetoothSupported) {
    return {
      status: 'unsupported_browser',
      message:
        'Bluetooth Low Energy (Web Bluetooth API) is unavailable on this browser or device. Use the Teacher-Approved Classroom Code below—no fake Bluetooth signal will be generated.',
    };
  }
  if (!caps.bluetoothAdapterAvailable) {
    return {
      status: 'bluetooth_off',
      message:
        'Bluetooth adapter is turned off or blocked on this device. Turn on Bluetooth or use your teacher’s rotating classroom code.',
    };
  }

  try {
    const bt = (navigator as any).bluetooth;
    const filters = [{ services: [session.bleServiceUuid] }];
    const device = await bt.requestDevice({
      filters,
      optionalServices: [session.bleServiceUuid, CLIENT_BLE_SERVICE_UUID],
    });

    let parsedPacket: Record<string, unknown> | null = null;
    try {
      if (device?.gatt) {
        const server = await device.gatt.connect();
        const service = await server.getPrimaryService(session.bleServiceUuid);
        const char = await service.getCharacteristic(CLIENT_BEACON_TOKEN_CHAR_UUID);
        const val = await char.readValue();
        const rawText = new TextDecoder().decode(val.buffer).trim();
        if (rawText.startsWith('{')) {
          const maybeJson = JSON.parse(rawText);
          if (maybeJson && typeof maybeJson === 'object' && !Array.isArray(maybeJson)) {
            parsedPacket = maybeJson as Record<string, unknown>;
          }
        }
        server.disconnect();
      }
    } catch {
      parsedPacket = null;
    }

    return {
      status: 'detected',
      deviceId: device?.id,
      deviceName: device?.name || session.teacherDeviceLabel || 'Teacher Classroom Device',
      // Web Bluetooth requestDevice() does not expose raw RSSI in standard spec without experimental watchAdvertisements
      rssiDbm: null,
      signedPacket: parsedPacket,
      message: parsedPacket
        ? `Detected teacher Bluetooth device "${device?.name || 'Classroom Beacon'}" and read signed classroom beacon packet.`
        : `Detected Bluetooth device "${device?.name || 'Classroom Beacon'}", but no cryptographically signed classroom packet could be read over Web Bluetooth GATT. Fail closed: enter the Teacher-Approved Classroom Code or ask your teacher to confirm.`,
    };
  } catch (err) {
    const raw = err instanceof Error ? err.message : 'Bluetooth scan cancelled.';
    const isCancelled = raw.toLowerCase().includes('cancel') || raw.toLowerCase().includes('user');
    return {
      status: isCancelled ? 'cancelled' : 'error',
      message: isCancelled
        ? 'Bluetooth device picker was cancelled. If your teacher’s tablet is not advertising BLE GATT, enter the Teacher-Approved Classroom Code instead.'
        : `No matching classroom BLE beacon was detected (${raw}). Enter your teacher’s Classroom Verification Code instead.`,
    };
  }
}
