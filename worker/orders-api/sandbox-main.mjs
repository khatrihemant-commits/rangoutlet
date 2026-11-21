// Sandbox ONLY. Never install this default export on the production orders-api Worker.
export {RangOutletOrders} from '../../.cache/shared-orders/rangoutlet-orders.mjs';
export default {fetch(){return new Response(null,{status:404});}};
