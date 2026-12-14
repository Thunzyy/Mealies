import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { Directory, File, Paths } from 'expo-file-system';
import { createReinstallBackup, type BackupStore } from './reinstallBackup';

/**
 * iOS keeps Keychain items when the app is deleted, so the backup lives there. Android clears its
 * Keystore on uninstall but restores Auto Backup folders: plugins/withReinstallBackup.js adds this
 * folder to the backup rules, and Google restores it when the app is installed again.
 */
const FOLDER = 'reinstall-backup';

const keychain: BackupStore = {
  get: name => SecureStore.getItemAsync(name),
  set: (name, value) => SecureStore.setItemAsync(name, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }),
  remove: name => SecureStore.deleteItemAsync(name),
};

const folder = () => new Directory(Paths.document, FOLDER);
const backedUpFiles: BackupStore = {
  async get(name) {
    const file = new File(folder(), name);
    return file.exists ? file.text() : null;
  },
  async set(name, value) {
    const directory = folder();
    if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
    const file = new File(directory, name);
    if (!file.exists) file.create();
    file.write(value);
  },
  async remove(name) {
    const file = new File(folder(), name);
    if (file.exists) file.delete();
  },
};

const none: BackupStore = { get: async () => null, set: async () => undefined, remove: async () => undefined };

export const reinstallBackup = createReinstallBackup(Platform.OS === 'ios' ? keychain : Platform.OS === 'android' ? backedUpFiles : none);
