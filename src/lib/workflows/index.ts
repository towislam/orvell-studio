import { registerWorkflows } from '@lovable.dev/workflows-sdk';
import { deliveryEmail } from './delivery-email';
import { downloadLinkCleanup, downloadLinkCleanupSchedule } from './download-link-cleanup';
import { uploadRecheck, uploadRecheckSchedule } from './upload-recheck';

export default registerWorkflows({ workflows: [deliveryEmail, uploadRecheck, downloadLinkCleanup], triggers: [uploadRecheckSchedule, downloadLinkCleanupSchedule] });
