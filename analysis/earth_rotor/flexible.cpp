// Planar, freely moving two-dimensional string with tension-only Kelvin-Voigt links.
// Input positions describe stressed, straight, unloaded geometry at nadir.
// Equilibrium tension includes Earth gradient and rotation. No fixed support.
#include <vector>
#include <cmath>
#include <algorithm>
using namespace std;
struct Vec {
    double x,y;
    Vec operator+(Vec u) const{return {x+u.x,y+u.y};}
    Vec operator-(Vec u) const{return {x-u.x,y-u.y};}
    Vec operator*(double k) const{return {x*k,y*k};}
    double dot(Vec u) const{return x*u.x+y*u.y;}
    double mag() const{return sqrt(dot(*this));}
};
const double mu=3.986004418e14, J=.5*1.08262668e-3*6378137.*6378137.;
Vec gravity(Vec r){double a=r.dot(r);return r*(-mu*(1+3*J/a)/(a*sqrt(a)));}
double energy(Vec x,Vec v){double a=x.mag();return .5*v.dot(v)-mu/a*(1+J/(a*a));}
extern "C" int flexible(int N,double* s,double* mass,double* lam,double* u,double* out,double* save){
 // N links, N+1 nodes, with s increasing from counter-tip (or hub) towards payload
 double rh=u[0],vh=u[1],w=u[2],P=u[3],E=u[4],damp=u[5],allow=u[6],dt=u[7],end=u[8],Et=u[9],follow=u[10];
 vector<Vec>x(N+1),v(x),acc(x);vector<double>spring(N),rest(N);
 double M=0,avg=0;
 for(int k=0;k<=N;k++){
    x[k]={rh-s[k],0};v[k]={0,vh-w*s[k]};
    avg+=mass[k]*(gravity(x[k]).x-w*w*s[k]);M+=mass[k];
 }
 // Required inertial acceleration in x at station s = avg/M + w²s
 double f=0,pre=0;
 for(int k=0;k<N;k++){
    f+=mass[k]*(gravity(x[k]).x-avg/M-w*w*s[k]);
    if(f<0)return -1;
    double EA=lam[k]*E;
    rest[k]=(s[k+1]-s[k])/(1+f/EA);
    spring[k]=EA/rest[k];
    pre=max(pre,f/lam[k]/allow);
 }
 mass[N]+=P;
 double post=0,postlow=1e30,postslack=-1;bool attached=true;
 double inst=0,mint=0,next=1;
 double peak=0,at=0,where=0,first=0,low=1e30,slack=-1;
 auto forces=[&](double t){
    inst=0;mint=1e30;
    for(int k=0;k<=N;k++)acc[k]=gravity(x[k]);
    for(int k=0;k<N;k++){
       Vec r=x[k+1]-x[k]; double l=r.mag();
       double tension=max(0.,spring[k]*(l-rest[k]+damp*r.dot(v[k+1]-v[k])/l));
       Vec a=r*(tension/l);
       acc[k]=acc[k]+a*(1/mass[k]);acc[k+1]=acc[k+1]-a*(1/mass[k+1]);
       double ratio=tension/lam[k]/allow;
       inst=max(inst,ratio);mint=min(mint,tension);
       if(!attached){post=max(post,ratio);postlow=min(postlow,tension);if(tension==0&&postslack<0)postslack=t;continue;}
       if(ratio>peak){peak=ratio;at=t;where=.5*(s[k]+s[k+1]);}
       if(t<=120)first=max(first,ratio);
       low=min(low,tension);if(slack<0&&tension==0)slack=t;
    }
 };
 forces(0);
 if(save) {save[0]=0; save[1]=inst; save[2]=mint;}
 double e_rel=0,r_rel=0,v_rel=0,rad=0,ang=0;
 double t=0,last=energy(x[N],v[N]),event=-1;
 for(int i=1;i<=ceil((end+follow)/dt);i++){
   for(int k=0;k<=N;k++){v[k]=v[k]+acc[k]*(dt*.5);x[k]=x[k]+v[k]*dt;}
   t=i*dt;forces(t);
   for(int k=0;k<=N;k++)v[k]=v[k]+acc[k]*(dt*.5);
   double curr=energy(x[N],v[N]);
   if(save && t>=next){
        int ix=(int)next*6;next+=1;
        double m=0,rvx=0,rvy=0,px=0,py=0,rad=1e50;
        for(int k=0;k<=N;k++){m+=mass[k];rvx+=mass[k]*v[k].x;rvy+=mass[k]*v[k].y;px+=mass[k]*x[k].x;py+=mass[k]*x[k].y;rad=min(rad,x[k].mag());}
        save[ix]=t;save[ix+1]=inst;save[ix+2]=mint;save[ix+3]=rad-6371000;save[ix+4]=(px*rvx+py*rvy)/(m*sqrt(px*px+py*py));save[ix+5]=sqrt(px*px+py*py)/m;
        if(rad<6371000+120000)break;
   }
   if(attached&&curr>=Et){
      event=t-dt*(curr-Et)/(curr-last);
      e_rel=curr;r_rel=x[N].mag();v_rel=v[N].mag();rad=x[N].dot(v[N])/r_rel;ang=x[N].x*v[N].y-x[N].y*v[N].x;
      if(follow<=0)break;
      attached=false;mass[N]-=P;forces(t);
   }
   if((attached&&t>=end)||(!attached&&t-event>=follow))break;
   last=curr;
 }
 double data[]={pre,first,peak,at,where/1e3,low,slack,event,e_rel,r_rel,v_rel,rad,ang,post,postlow,postslack};
 copy(data,data+16,out);return 0;
}
