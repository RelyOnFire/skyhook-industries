"""Three-cycle check in hub coordinates with optional endpoint correction."""
import ctypes as ct
import json
import math
import pathlib
import sys
import numpy as np
P=ct.c_void_p
B=ct.CDLL(str(pathlib.Path(sys.argv[1]).resolve())).block
B.argtypes=[P,ct.c_int,P,P,ct.c_double,ct.c_int,ct.c_double,ct.c_double,P,ct.c_int]
fields='F mdot kW nu1 nu2 k1 k2 I lA lB Rohm hmax gate t_off tq1 tq2 t_tq tq_mdot'.split()
R=6371000.
def axis(a):return np.array([math.cos(a),math.sin(a)])
def normal(d):return np.array([-d[1],d[0]])
def point(y,L):return y[:2]+L*axis(y[4]),y[2:4]+L*y[5]*normal(axis(y[4]))
def run(a,dt,retune=False):
    L=a['cargo_station_m'];mass=a['cargo_kg'];v=a['cargo_speed_at_catch_m_s']
    p=np.array([[0,a['hub_kg_without_propellant'],0,0]]+[[n[k] for k in ['station_m','mass_kg','drag_area_times_Cd_m2','fibre_kg_per_m']] for n in a['nodes']],dtype=float)
    loaded=p.copy()
    loaded[np.argmax(p[:,0]),1]+=mass
    b=a['start']
    y=np.array([b[k] for k in 'centre_of_mass_x centre_of_mass_z vx vz arm_angle spin'.split()]+[a['propellant_loaded_kg'],0.,0.])
    c=p[:,0]@p[:,1]/(sum(p[:,1])+y[6])
    y[:2],y[2:4]=point(y,-c)
    rh=np.linalg.norm(y[:2]);vh=np.linalg.norm(y[2:4]);w=y[5]
    start=y.copy()
    def tip(y):
        x,u=point(y,L)
        return x, u, v*normal(x)/np.linalg.norm(x)-u
    def propagate(q,y,cmd,take=True):
        H=cmd.get('perigees',0)
        control=np.array([cmd.get(k,0) for k in fields],float)
        diag=np.zeros(5)
        z=y.copy()
        flag=B(q.ctypes.data,len(q),control.ctypes.data,z.ctypes.data,dt if H else min(dt/2,.5),H,a['release_energy_J_per_kg'],a['allowable_J_per_kg'],diag.ctypes.data,take)
        if flag:raise ValueError((a['name'],flag,H,y[-1]))
        return z,diag
    def fit(y,cmd):
        # Match radius, horizontal speed, accumulated angle modulo a revolution and spin at a COM perigee.
        keys=['I' if cmd['I'] else 'k1','k2','tq1','tq2']
        scales=np.array([150 if cmd['I'] else 1,1,1e6,1e6])
        def trial(x):
            adj={k:float(cmd[k]+d) for k,d in zip(keys,x*scales)}
            z=propagate(p,y,{**cmd,**adj},False)[0]
            rr=np.linalg.norm(z[:2]);beta=math.remainder(z[4]-math.pi-math.atan2(z[1],z[0]),2*math.pi)
            return np.array([(rr-rh)/1000,normal(z[:2])@z[2:4]/rr-vh,1000*beta,L*(z[5]-w)]),adj
        x=np.zeros(4)
        for k in range(7):
            f,adj=trial(x)
            if np.linalg.norm(f,np.inf)<1e-5:break
            h=1e-5 if k==0 else 2e-6
            jac=np.column_stack([(trial(x+q)[0]-f)/h for q in np.eye(4)*h])
            x-=np.linalg.solve(jac,f)
        f,adj=trial(x)
        assert np.linalg.norm(f,np.inf)<1e-3 and abs(adj[keys[0]]/scales[0])<=1 and abs(adj['k2'])<=1
        return {**cmd,**adj},adj
    rows=[]
    for j in range(4):
        t=y[8];fuel=y[6];power=y[7];pos,vel,dv=tip(y)
        r=dict(catch=j+1,epoch_s=t,altitude_km=(np.linalg.norm(pos)-R)/1e3,speed_error_m_s=np.linalg.norm(dv),
               radius_error_m=np.linalg.norm(pos)-(rh-L),tip_state=np.r_[pos,vel].tolist())
        # Impulse at actual tip. Relative change in hub velocity is the new centroid's impulse
        # minus the rotational contribution. Release imparts no impulse in hub coordinates.
        M=loaded[:,1].sum()+fuel;c=loaded[:,0]@loaded[:,1]/M
        inertia=(loaded[:,0]**2)@loaded[:,1]-M*c*c
        n=normal(axis(y[4]));dw=mass*(L-c)*n.dot(dv)/inertia
        y[2:4]+=mass/M*dv-n*c*dw
        y[5]+=dw
        y,sw=propagate(loaded,y,{})
        x,u,_=tip(y)
        r.update(swing_s=y[8]-t,load_peak=sw[1],release=np.r_[x,u].tolist(),release_height_km=(np.linalg.norm(x)-R)/1000)
        rows.append(r)
        if j==3:break
        blocks=a['controls_by_cycle'][j];diags=[sw]
        trim=0
        for i,cmd in enumerate(blocks):
            if retune and i==len(blocks)-1:
                cmd,r['last_block']=fit(y,cmd)
            t0=y[8]; y,d=propagate(p,y,cmd);diags.append(d)
            cut=min(cmd['t_off'],y[8]);mid=max(t0,min(cmd['t_tq'],cut))
            trim+=cmd['tq_mdot']*(abs(cmd['tq1'])*(mid-t0)+abs(cmd['tq2'])*max(0,cut-mid))
        D=np.array(diags)
        r.update(days=(y[8]-t)/86400,propellant_kg=fuel-y[6],remaining_kg=y[6],trim_kg=trim,min_clearance_km=D[:,0].min()/1e3,
                 min_axial_N=D[:,2].min(),coast_peak=D[1:,1].max(),energy_MWh=(y[7]-power)/3.6e9,bus_peak_MW=D[:,3].max()/1e6,max_throttle=D[:,4].max())
    return rows

if __name__ == '__main__':
    here = pathlib.Path(__file__).resolve().parent
    public = here.parents[1] / 'public/research/earth-rotor'
    for name,days,tonnes in [('electric-300',7.642,3.072),('electrodynamic',17.388,.521)]:
        path = (here if name=='electrodynamic' else public) / (name+'.json')
        case = json.loads(path.read_text())
        case['controls_by_cycle'] = json.loads((here/(name+'-controls.json')).read_text())
        results = run(case,1.,True)
        completed = results[:3]
        mean_days = np.mean([r['days'] for r in completed])
        mean_t = np.mean([r['propellant_kg'] for r in completed])/1000
        print(name, 'days', mean_days, 'tonnes', mean_t, 'first release (s)', results[0]['swing_s'])
        assert abs(mean_days-days)<.001 and abs(mean_t-tonnes)<.001
        for r in results[1:]:
            assert abs(r['radius_error_m'])<.01 and r['speed_error_m_s']<.001
