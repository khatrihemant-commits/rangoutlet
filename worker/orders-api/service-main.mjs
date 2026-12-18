// Dedicated RangOutlet orders Worker (service name: rangoutlet-orders).
export {RangOutletOrders} from '../../.cache/shared-orders/rangoutlet-orders.mjs';
export default {fetch:()=>new Response('{}',{status:404,headers:{'content-type':'application/json'}})};
