mergeInto(LibraryManager.library, {
  AV_Label:function(ptr){
    var label=document.getElementById('av-notice');
    if(!label){label=document.createElement('div');label.id='av-notice';label.setAttribute('role','status');
      label.style.cssText='position:fixed;bottom:6%;left:50%;transform:translateX(-50%);color:white;background:#0c101bd9;padding:12px 18px;border-radius:8px;text-align:center;max-width:82vw;word-break:keep-all;pointer-events:none;font:500 16px/1.65 system-ui;z-index:99';document.body.appendChild(label);}
    var msg=UTF8ToString(ptr);if(label.textContent!==msg)label.textContent=msg;label.hidden=!msg;
  },
  AV_Start: function(basePtr,live,plate,mask){
    var root=UTF8ToString(basePtr)+'/Vision/';
    var state={active:true,phase:0,video:document.createElement('video'),models:[],empty:0,smooth:new Float32Array(256*256),seq:0};
    window.avenboomCamera=state;
    state.stop=function(){
      state.active=false;
      if(state.video.srcObject)state.video.srcObject.getTracks().forEach(function(t){t.stop()});
      state.models.forEach(function(m){m.close()});state.models=[];
    };
    window.addEventListener('pagehide',state.stop,{once:true});
    function status(code){ if(state.active) SendMessage('Avenboom','CameraStatus',String(code)); }
    function upload(id,src,isMask){
      var old=GLctx.getParameter(GLctx.TEXTURE_BINDING_2D),flip=GLctx.getParameter(GLctx.UNPACK_FLIP_Y_WEBGL);
      GLctx.bindTexture(GLctx.TEXTURE_2D,GL.textures[id]);
      GLctx.pixelStorei(GLctx.UNPACK_FLIP_Y_WEBGL,false);
      if(isMask) GLctx.texSubImage2D(GLctx.TEXTURE_2D,0,0,0,256,256,GLctx.RED,GLctx.UNSIGNED_BYTE,src);
      else GLctx.texSubImage2D(GLctx.TEXTURE_2D,0,0,0,GLctx.RGBA,GLctx.UNSIGNED_BYTE,src);
      GLctx.pixelStorei(GLctx.UNPACK_FLIP_Y_WEBGL,flip);GLctx.bindTexture(GLctx.TEXTURE_2D,old);
    }
    function start(){
      var v=state.video;v.muted=true;v.playsInline=true;
      return navigator.mediaDevices.getUserMedia({video:{width:{ideal:640,max:1280},height:{ideal:480,max:720},facingMode:'user'},audio:false}).then(function(stream){
        v.srcObject=stream;if(!state.active){state.stop();return;}
        return v.play();
      }).then(function(){
        if(!state.active)return;
        return import(root+'vision.mjs').then(function(lib){
          return lib.FilesetResolver.forVisionTasks(root+'wasm').then(function(files){
            function make(cls,file,extra){
              return cls.createFromOptions(files,Object.assign({baseOptions:{modelAssetPath:root+file,delegate:'CPU'},runningMode:'VIDEO'},extra)).then(function(m){
                if(!state.active){m.close();throw Error('closed');}state.models.push(m);return m;
              });
            }
            return make(lib.ImageSegmenter,'person.tflite',{outputConfidenceMasks:true,outputCategoryMask:false}).then(function(){
              return make(lib.PoseLandmarker,'pose_landmarker_lite.task',{numPoses:1});
            }).then(function(){return make(lib.FaceLandmarker,'face_landmarker.task',{numFaces:1})})
            .then(function(){return make(lib.HandLandmarker,'hand_landmarker.task',{numHands:2})});
          });
        });
      }).then(function(){
        if(!state.active)return;
        if(v.videoWidth>2048||v.videoHeight>2048)throw Error('Camera size');
        SendMessage('Avenboom','VideoSize',v.videoWidth+','+v.videoHeight);
        status(1);state.ready=true;
      });
    }
    function fail(e){if(state.active){console.warn('Avenboom camera:',e.message);status(-1);state.stop()}}
    state.pixels=new Uint8Array(65536);state.last=-100;state.face=[];state.hands=[];
    state.tick=function(){
      if(!state.active||!state.ready)return;
      var now=performance.now(),v=state.video;if(now-state.last<55||v.readyState<2||v.currentTime===state.stamp)return;
      state.stamp=v.currentTime;state.last=now;
      try {
        upload(live,v,false);
        var count=0;
        state.models[0].segmentForVideo(v,now,function(result){
          var mat=result.confidenceMasks[0],src=mat.getAsFloat32Array();
          for(var y=0;y<256;y++)for(var x=0;x<256;x++){
            var i=y*256+x,p=src[Math.floor(y*mat.height/256)*mat.width+Math.floor(x*mat.width/256)];
            if(p>.5)count++;
            var a=state.smooth[i];a+=(p-a)*(p>a ? .88 : .48);state.smooth[i]=a;state.pixels[i]=Math.round(a*255);
          }
        });
        upload(mask,state.pixels,true);
        if(state.phase===0){
          if(count>550){state.empty=0;status(1);return;}
          if(!state.empty)state.empty=now;
          if(now-state.empty<1200)return;
          upload(plate,v,false);state.phase=1;status(2);
        }
        var pose=state.models[1].detectForVideo(v,now).landmarks[0]||[];
        if(state.seq%3===0)state.face=state.models[2].detectForVideo(v,now).faceLandmarks[0]||[];
        if(state.seq%2===0)state.hands=state.models[3].detectForVideo(v,now).landmarks;
        state.seq++;
        function point(p){return {x:p.x,y:p.y,z:p.z,v:p.visibility==null?1:p.visibility}}
        var frame={pose:pose.map(point),face:state.face.map(point),a:(state.hands[0]||[]).map(point),b:(state.hands[1]||[]).map(point)};
        SendMessage('Avenboom','Receive',JSON.stringify(frame));
      }catch(e){fail(e)}
    };
    Promise.resolve().then(start).catch(fail);
  },
  AV_Frame:function(){var c=window.avenboomCamera;if(c)c.tick()},
  AV_Reset:function(){var c=window.avenboomCamera;if(c){c.empty=0;c.phase=0;c.smooth.fill(0)}},
  AV_Stop:function(){var c=window.avenboomCamera;if(c)c.stop();window.avenboomCamera=null}
});
