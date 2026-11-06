// Dev-only stub: replaces src/supabase.js so the UI can be viewed without a database
const now=Date.now(), d=n=>new Date(now-n*864e5).toISOString();
let rows=[
 {id:'1',tag:'R-0001',material:'TFL',finish:'L03 - White',thickness:0.75,length_in:45,width_in:61,sq_ft:19.1,location:'Rack A',source_program:'43409 A2',status:'Programmed - Not Cut',labeled:false,created_at:d(0),created_by:'tyler@elementcontract.com',days_on_hand:0,aging:false,notes:''},
 {id:'2',tag:'R-0002',material:'TFL',finish:'L04 - Modern Oak',thickness:1.125,length_in:79,width_in:61,sq_ft:33.5,location:'Rack B',source_program:'43572 Top',status:'Available',labeled:true,labeled_by:'cnc1',labeled_at:d(1),cut_detected_at:d(1),available_at:d(1),created_at:d(2),created_by:'bryan@elementcontract.com',days_on_hand:1,aging:false,notes:''},
 {id:'3',tag:'R-0003',material:'TFL',finish:'L03 - White',thickness:0.75,length_in:36,width_in:61,sq_ft:15.3,location:'Rack A',source_program:'43409 Backer',status:'Reserved',reserved_for:'43614 MBF Fronts',labeled:true,created_at:d(5),created_by:'tyler@elementcontract.com',days_on_hand:4,aging:false,notes:'',status_by:'tyler@elementcontract.com',status_at:d(0)},
 {id:'4',tag:'R-0004',material:'Frosted Acrylic',finish:'Frosted',thickness:0.25,length_in:28,width_in:48,sq_ft:9.3,location:'Rack H',source_program:'43409 Plex Jig',status:'Available',labeled:true,created_at:d(120),created_by:'tyler@elementcontract.com',available_at:d(119),days_on_hand:119,aging:true,notes:'Protective film on'},
 {id:'5',tag:'R-0005',material:'TFL',finish:'L05 - Black',thickness:0.5,length_in:24,width_in:30,sq_ft:5,location:'Rack D',source_program:'43572 DB1',status:'Used',labeled:true,created_at:d(9),created_by:'bryan@elementcontract.com',status_by:'cnc1',status_at:d(2),days_on_hand:7,aging:false},
];
const settings={materials:['TFL','HPL','Plywood','Clear Acrylic','Frosted Acrylic'],thicknesses:[1.125,0.75,0.5,0.25],locations:['Rack A','Rack B','Rack C','Rack D','Rack E','Rack F','Rack G','Rack H'],finishes:['L01 - Modern Ash','L02 - Uptown','L03 - White','L04 - Modern Oak','L05 - Black','L06 - Slate Gray','L07 - Fog Gray','L08 - Hard Rock Maple','L10 - Blond Echo','L11 - Studio Teak','L12 - Noce'],aging_days:90};
export const supabase={auth:{getSession:async()=>({data:{session:{user:{id:'u1'}}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>{}}};
export const loginName=(e,u)=>u||e||'';export const toLoginEmail=x=>x;
export const fetchMyAccess=async()=>({user_id:'u1',email:'avery@elementcontract.com',display_name:'Avery',rem_role:'Admin'});
export const markPasswordChanged=async()=>{};
export const fetchSettings=async()=>settings; export const fetchRemnants=async()=>rows;
export const fetchSync=async()=>({last_synced_at:new Date(now-4*60000).toISOString(),programs_ran:9,flipped:1,last_error:null});
export const fetchHistory=async()=>[];
export const logRemnant=async r=>{rows.unshift({...r,id:String(rows.length+1),tag:'R-000'+(rows.length+1),sq_ft:(r.length_in*r.width_in/144).toFixed(1),created_at:new Date().toISOString(),days_on_hand:0,labeled:false});return{data:{}}};
export const updateRemnant=async(id,patch)=>{rows=rows.map(r=>r.id===id?{...r,...patch}:r);return{}};
export const deleteRemnant=async id=>{rows=rows.filter(r=>r.id!==id);return{}};
export const checkCutlistNow=async()=>({ok:true});
export const listUsers=async()=>({data:[]});export const setUserRole=async()=>({});export const updateSettings=async()=>({});
export const subscribeToRack=()=>()=>{};
