import i18n from '../i18n';
import { AlertController, type AppAlertButton, type AppAlertOptions } from './alertController';

export const alertController = new AlertController(error => {
  alertController.alert(i18n.t('common.error'), error instanceof Error ? error.message : i18n.t('common.actionFailed'));
});

/** App-owned alerts share one themed surface, including calls from utilities. */
export const AppAlert = {
  alert(title: string, message?: string, buttons?: AppAlertButton[], options?: AppAlertOptions): void {
    alertController.alert(title, message, buttons, options);
  },
};
