// Only the named service entrypoint serves requests; never expose a public orders API.
export {RangOutletOrders} from '../../.cache/shared-orders/rangoutlet-orders.mjs';
export default {fetch(){return new Response(null,{status:404});}};
