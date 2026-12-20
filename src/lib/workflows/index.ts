import { registerWorkflows } from '@lovable.dev/workflows-sdk';
import { deliveryEmail } from './delivery-email';

export default registerWorkflows({ workflows: [deliveryEmail] });
