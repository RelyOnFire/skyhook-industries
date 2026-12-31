"""Replay the flexible arms. The C++ solver fills the per-step diagnostics."""
import ctypes as ct
import json
import pathlib
import sys
import numpy as np
P=ct.c_void_p
B=ct.CDLL(str(pathlib.Path(sys.argv[1]).resolve())).flexible
B.argtypes=[ct.c_int]+[P]*6
def test(args):
    a,n,loss,dt,E,smooth=args
    js=a['nodes']
    L=a['cargo_station_m'];C=-a['counter_tip_station_m']
    sides=[x for x in [-1,1] if x>0 or C>0]
    stations=[];fib=[];total=[]
    for sign in sides:
        cells=[v for v in js if v['station_m']*sign>0 and v['fibre_kg_per_m']>0]
        width=(C if sign<0 else L)/len(cells)
        mid=np.arange(n*len(cells))+.5
        raw=np.array([v['fibre_kg_per_m'] for v in cells])
        extra=np.array([v['mass_kg']/width for v in cells])-raw*1.2
        # Retain exact wire plus passive mass, distribute the structural fibre by interpolation or cell averages
        line=np.repeat(raw,n)
        if smooth:
            from scipy.interpolate import PchipInterpolator
            line=PchipInterpolator(np.arange(len(raw))+.5,raw)(mid/n)
            line*=raw.sum()*n/line.sum()
        mass=(1.2*line+np.repeat(extra,n))*width/n
        stations.extend((mid*width/n*sign)[::sign]);fib.extend(line[::sign]);total.extend(mass[::sign])
    s=np.r_[np.linspace(-C,0,n*20+1)[:-1] if C else [],np.linspace(0,L,n*20+1)]
    m=np.zeros(len(s)); m[1:]+=np.array(total)*.5;m[:-1]+=np.array(total)*.5
    for v in js:
        if v['fibre_kg_per_m']==0:m[0 if v['station_m']<0 else -1]+=v['mass_kg']
    m[np.argmin(abs(s))]+=a['hub_kg_without_propellant']+a['propellant_loaded_kg']
    assert abs(m.sum()-300000-a['propellant_loaded_kg'])<.01
    w=a['start']['spin']
    vh=a['cargo_speed_at_catch_m_s']+L*w
    u=np.array([6671000.+L,vh,w,a['cargo_kg'],E*324e9/1790,loss,a['allowable_J_per_kg'],dt,950,a['release_energy_J_per_kg'],a.get('follow',0.)])
    out=np.zeros(16);lam=np.array(fib)
    record=a.get("record")
    status = B(len(lam),s.ctypes.data,m.ctypes.data,lam.ctypes.data,u.ctypes.data,out.ctypes.data,None if record is None else record.ctypes.data)
    if status: raise ValueError('Initial preload failure')
    return dict(case=a['name'],refinement=n,loss=loss,dt=dt,modulus_factor=E,smooth=smooth,**dict(zip('pre peak120 peak time_s station_km minimum_N slack_s release_s energy_J_kg end_radius_m end_speed_m_s radial_m_s angular post_peak post_low_N post_slack_s'.split(),out)))

if __name__ == '__main__':
    here = pathlib.Path(__file__).resolve().parent
    public = here.parents[1] / 'public/research/earth-rotor'
    traces = []
    for name, peak, release in [('electric-300',1.36312,658.01),('astra-220',.91975,375.23),('electrodynamic',1.749,0)]:
        path = (here if name=='electrodynamic' else public) / (name+'.json')
        case = json.loads(path.read_text())
        full = case['propellant_loaded_kg']
        runs = [(full,.01)]
        if name=='astra-220':
            runs += [(full,0.), (0.,.01)]
        for fuel, damping in runs:
            nominal = fuel==full and damping==.01
            long_run = name=='astra-220' and nominal and '--coast' in sys.argv
            follow = 14000 if long_run else 600
            buf = np.full((follow+1000,6),np.nan)
            params = {**case, 'propellant_loaded_kg':fuel, 'follow':follow, 'record':buf}
            z = test((params,8,damping,.005,.7,True))
            print(name,round(fuel),damping,{k:round(float(z[k]),5) for k in
                ['peak','time_s','release_s','slack_s','post_slack_s']},flush=True)
            if not nominal:
                assert abs(z['post_slack_s']-(438.715 if not fuel else 418.805))<.1
                continue
            assert abs(z['peak']-peak)<.001
            if name=='electrodynamic':
                assert abs(z['slack_s']-71.94)<.1
                continue
            assert abs(z['release_s']-release)<.01 and z['slack_s']<0
            if name=='electric-300':
                assert abs(z['post_slack_s']-717.935)<.02
            else:
                assert z['post_slack_s']<0
            if long_run:
                perigee = np.flatnonzero((buf[:-1,4]<0)&(buf[1:,4]>=0)&(buf[:-1,0]>z['release_s']+60))
                assert len(perigee)
                print('Next perigee by',buf[perigee[0]+1,0],'s')
            traces.append(buf[:901,1].copy())
            np.testing.assert_allclose(buf[:901,0],np.arange(901),atol=1e-5)
    payload = 'seconds,electric_300_ratio,astra_220_ratio\n'+''.join(
        f'{t},{x:.5f},{y:.5f}\n' for t,(x,y) in enumerate(zip(*traces)))
    path = public / 'loads.csv'
    if '--write' in sys.argv:
        path.write_text(payload)
    else:
        expected = np.loadtxt(path,delimiter=',',skiprows=1)
        np.testing.assert_allclose(expected[:,1:],np.array(traces).T,atol=.00002,rtol=0)
