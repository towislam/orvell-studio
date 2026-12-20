import { registerWorkflows } from '@lovable.dev/workflows-sdk';
import { deliveryEmail } from './delivery-email';
import { uploadRecheck, uploadRecheckSchedule } from './upload-recheck';

export default registerWorkflows({ workflows: [deliveryEmail, uploadRecheck], triggers: [uploadRecheckSchedule] });
