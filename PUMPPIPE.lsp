;;;==================================================================
;;; PUMPPIPE.lsp - pump piping plan (top view, single line) from the web page
;;;------------------------------------------------------------------
;;; The web page (index.html) works out the 2D geometry of everything inside
;;; the dashed "minimum footprint" frame - pipe centrelines, valve symbols,
;;; pump outlines - and the bridge (Start-PumpBridge.ps1) writes it to a data
;;; file. This file only draws what that file lists; no layout rules live here,
;;; so the 3D model and the drawing can never disagree.
;;;
;;; Same pattern as CAD_ParametricSump: the bridge SendCommands
;;;   (load "C:/path/PUMPPIPE.lsp")(PP_DrawFromFile "C:/path/pumppipe_plan.txt")
;;; and waits for pumppipe_result.txt (OK|... or ERR|...) next to the data file.
;;;
;;; Data file, one item per line, fields separated by | (units mm):
;;;   S|L|W                          drawing size (frame), used for zooming
;;;   L|layer|x1|y1|x2|y2            line
;;;   P|layer|closed|x1|y1|x2|y2...  lightweight polyline
;;;   C|layer|x|y|r                  circle
;;;   A|layer|x|y|r|a0|a1            arc, radians, counter-clockwise
;;;   T|layer|x|y|h|rot|just|text    text, rot in degrees, just = MC or BL
;;;   D|layer|x1|y1|x2|y2|qx|qy|rot  rotated dimension, rot in degrees
;;;   # ...                          comment
;;;
;;; Commands:
;;;   PUMPPIPE  - start the bridge and open the page
;;;   PP_FILE   - draw from a data file picked by hand
;;;   PP_CLEAR  - erase everything this tool drew (XDATA tag PUMPPIPE_TOOL)
;;;
;;; Everything is prefixed PP_ so it cannot collide with the SUMP tools.
;;; NOTE: pure ASCII on purpose - AutoCAD's LISP reader mangles UTF-8 CJK.
;;;==================================================================
(vl-load-com)

(setq *PP_APP*  "PUMPPIPE_TOOL"
      *PP_VER*  "V1.0"
      *PP_PORT* "8996"
      *PP_GAP*  2000.0)          ; clear space between generated drawings

;; layer, colour, linetype (nil = Continuous)
(setq *PP_LAYERS*
  (list (list "PP_BOUNDARY" 5 "DASHED")
        (list "PP_EQUIP"    8 nil)
        (list "PP_CENTER"   1 "CENTER")
        (list "PP_PIPE"     4 nil)
        (list "PP_VALVE"    3 nil)
        (list "PP_TEXT"     7 nil)
        (list "PP_DIM"      2 nil)))

;; per-entity linetype scale, so the dashes read at plan scale in mm
(setq *PP_LTSCALE* (list (cons "PP_BOUNDARY" 20.0) (cons "PP_CENTER" 10.0)))

;;;------------------------------------------------------------------
;;; helpers
;;;------------------------------------------------------------------
(setq *PP_ERR* "" *PP_MSG* "")

(defun PP_fail (msg) (setq *PP_ERR* msg) (princ (strcat "\n*** PUMPPIPE ERROR: " msg)) nil)
(defun PP_num (v) (rtos v 2 0))

(defun PP_init ()
  (setq *PP_DOC* (vla-get-ActiveDocument (vlax-get-acad-object))
        *PP_MS*  (vla-get-ModelSpace *PP_DOC*))
  T)

;; XDATA tag via entmod - vla-SetXData silently fails with a variant array
(defun PP_tag (obj / en ed)
  (regapp *PP_APP*)
  (setq en (vlax-vla-object->ename obj) ed (entget en))
  (entmod (append ed (list (list -3 (list *PP_APP* (cons 1000 "PUMPPIPE"))))))
  obj)

(defun PP_ssget-tagged () (ssget "_X" (list (cons -3 (list (list *PP_APP*))))))

(defun PP_tagged-extents ( / ss i e lo hi minx miny maxx maxy)
  (setq minx nil)
  (if (setq ss (PP_ssget-tagged))
    (progn (setq i 0)
      (repeat (sslength ss)
        (setq e (vlax-ename->vla-object (ssname ss i)))
        (if (not (vl-catch-all-error-p
                   (vl-catch-all-apply 'vla-GetBoundingBox (list e 'lo 'hi))))
          (progn
            (setq lo (vlax-safearray->list lo) hi (vlax-safearray->list hi))
            (if (null minx)
              (setq minx (car lo) miny (cadr lo) maxx (car hi) maxy (cadr hi))
              (setq minx (min minx (car lo)) miny (min miny (cadr lo))
                    maxx (max maxx (car hi)) maxy (max maxy (cadr hi))))))
        (setq i (1+ i)))))
  (if minx (list minx miny maxx maxy)))

(defun PP_load-linetype (name / lts)
  (setq lts (vla-get-Linetypes *PP_DOC*))
  (if (vl-catch-all-error-p (vl-catch-all-apply 'vla-Item (list lts name)))
    (progn
      (vl-catch-all-apply 'vla-Load (list lts name "acadiso.lin"))
      (if (vl-catch-all-error-p (vl-catch-all-apply 'vla-Item (list lts name)))
        (vl-catch-all-apply 'vla-Load (list lts name "acad.lin")))))
  (not (vl-catch-all-error-p (vl-catch-all-apply 'vla-Item (list lts name)))))

;; create missing layers only - an existing layer keeps the user's settings
(defun PP_ensure-layers ( / lays lay)
  (setq lays (vla-get-Layers *PP_DOC*))
  (foreach d *PP_LAYERS*
    (setq lay (vl-catch-all-apply 'vla-Item (list lays (car d))))
    (if (vl-catch-all-error-p lay)
      (progn
        (setq lay (vla-Add lays (car d)))
        (vla-put-Color lay (cadr d))
        (if (and (caddr d) (PP_load-linetype (caddr d)))
          (vla-put-Linetype lay (caddr d)))))))

;; split "a|b|c" into ("a" "b" "c")
(defun PP_split (s / out pos)
  (setq out '())
  (while (setq pos (vl-string-search "|" s))
    (setq out (cons (substr s 1 pos) out)
          s   (substr s (+ pos 2))))
  (reverse (cons s out)))

(defun PP_pt (x y) (vlax-3d-point (+ *PP_BX* x) (+ *PP_BY* y) 0.0))
(defun PP_rad (deg) (* pi (/ deg 180.0)))

;;;------------------------------------------------------------------
;;; one data line -> one entity
;;;------------------------------------------------------------------
(defun PP_draw-item (f / ty lay n obj arr pts i x y s j lts)
  (setq ty (car f) lay (cadr f))
  (cond
    ((= ty "L")
     (setq n (mapcar 'atof (cddr f)))
     (setq obj (vla-AddLine *PP_MS* (PP_pt (nth 0 n) (nth 1 n)) (PP_pt (nth 2 n) (nth 3 n)))))
    ((= ty "P")
     (setq n (mapcar 'atof (cdddr f)) pts '() i 0)
     (while (< i (length n))
       (setq pts (append pts (list (+ *PP_BX* (nth i n)) (+ *PP_BY* (nth (1+ i) n))))
             i (+ i 2)))
     (setq arr (vlax-make-safearray vlax-vbDouble (cons 0 (1- (length pts)))))
     (vlax-safearray-fill arr pts)
     (setq obj (vla-AddLightWeightPolyline *PP_MS* arr))
     (if (= (nth 2 f) "1") (vla-put-Closed obj :vlax-true)))
    ((= ty "C")
     (setq n (mapcar 'atof (cddr f)))
     (setq obj (vla-AddCircle *PP_MS* (PP_pt (nth 0 n) (nth 1 n)) (nth 2 n))))
    ((= ty "A")
     (setq n (mapcar 'atof (cddr f)))
     (setq obj (vla-AddArc *PP_MS* (PP_pt (nth 0 n) (nth 1 n)) (nth 2 n) (nth 3 n) (nth 4 n))))
    ((= ty "T")
     (setq x (atof (nth 2 f)) y (atof (nth 3 f)) j (nth 6 f) s (nth 7 f))
     (if (null s) (setq s ""))
     (setq obj (vla-AddText *PP_MS* s (PP_pt x y) (atof (nth 4 f))))
     (if (= j "MC")
       (progn (vla-put-Alignment obj 10)          ; acAlignmentMiddleCenter
              (vla-put-TextAlignmentPoint obj (PP_pt x y))))
     (vla-put-Rotation obj (PP_rad (atof (nth 5 f)))))
    ((= ty "D")
     (setq n (mapcar 'atof (cddr f)))
     (setq obj (vla-AddDimRotated *PP_MS* (PP_pt (nth 0 n) (nth 1 n)) (PP_pt (nth 2 n) (nth 3 n))
                                  (PP_pt (nth 4 n) (nth 5 n)) (PP_rad (nth 6 n))))
     (vl-catch-all-apply 'vla-put-TextHeight (list obj 150.0))
     (vl-catch-all-apply 'vla-put-ArrowheadSize (list obj 100.0))
     (vl-catch-all-apply 'vla-put-PrimaryUnitsPrecision (list obj 0))))
  (if obj
    (progn
      (vla-put-Layer obj lay)
      (vla-put-Color obj 256)                      ; ByLayer
      (if (setq lts (assoc lay *PP_LTSCALE*))
        (vl-catch-all-apply 'vla-put-LinetypeScale (list obj (cdr lts))))
      (PP_tag obj)
      (setq *PP_COUNT* (1+ *PP_COUNT*)))))

;;;------------------------------------------------------------------
;;; read the data file and draw
;;;------------------------------------------------------------------
(defun PP_draw-file (path / f line fields ext size r)
  (PP_ensure-layers)
  ;; every run adds a new drawing; park it to the right of the previous ones
  (setq ext (PP_tagged-extents))
  (if ext
    (setq *PP_BX* (+ (caddr ext) *PP_GAP*) *PP_BY* (cadr ext) *PP_PLACED* T)
    (setq *PP_BX* 0.0 *PP_BY* 0.0 *PP_PLACED* nil))
  (setq *PP_COUNT* 0 *PP_BAD* 0 size nil)
  (vla-StartUndoMark *PP_DOC*)
  (setq f (open path "r"))
  (while (setq line (read-line f))
    (setq line (vl-string-trim " \t\r\n" line))
    (if (and (> (strlen line) 0) (/= (substr line 1 1) "#"))
      (progn
        (setq fields (PP_split line))
        (if (= (car fields) "S")
          (setq size (list (atof (cadr fields)) (atof (caddr fields))))
          (if (vl-catch-all-error-p (setq r (vl-catch-all-apply 'PP_draw-item (list fields))))
            (setq *PP_BAD* (1+ *PP_BAD*)))))))
  (close f)
  (vla-EndUndoMark *PP_DOC*)
  (if size
    (vl-catch-all-apply 'vla-ZoomWindow
      (list (vlax-get-acad-object)
            (vlax-3d-point (- *PP_BX* 1500.0) (- *PP_BY* 1500.0) 0.0)
            (vlax-3d-point (+ *PP_BX* (car size) 1500.0) (+ *PP_BY* (cadr size) 1500.0) 0.0))))
  (cond
    ((= *PP_COUNT* 0) (PP_fail "Nothing in the data file could be drawn."))
    (t
     (setq *PP_MSG*
       (strcat (itoa *PP_COUNT*) " objects at (" (PP_num *PP_BX*) "," (PP_num *PP_BY*) ")"
               (if size (strcat ", frame " (PP_num (car size)) " x " (PP_num (cadr size)) " mm") "")
               (if (> *PP_BAD* 0) (strcat ", " (itoa *PP_BAD*) " item(s) skipped") "")
               (if *PP_PLACED* ", placed right of the previous drawing" "")
               ". One U undoes it; PP_CLEAR removes all of them."))
     (princ (strcat "\nPUMPPIPE " *PP_MSG*))
     T)))

(defun PP_result-path (datapath)
  (if datapath (strcat (vl-filename-directory datapath) "\\pumppipe_result.txt")))

(defun PP_write-result (path msg / f)
  (if (and path (setq f (open path "w")))
    (progn (write-line msg f) (close f))))

;;;------------------------------------------------------------------
;;; (PP_DrawFromFile path) - entry point used by the bridge
;;;------------------------------------------------------------------
(defun PP_DrawFromFile (path / res ok)
  (setq res (PP_result-path path) *PP_ERR* "")
  (PP_init)
  (setq ok
    (cond
      ((not (findfile path)) (PP_fail (strcat "Data file not found: " path)))
      (t (PP_draw-file path))))
  (if ok
    (PP_write-result res (strcat "OK|" *PP_MSG*))
    (PP_write-result res (strcat "ERR|" *PP_ERR*)))
  (princ)
  ok)

;;;------------------------------------------------------------------
;;; commands
;;;------------------------------------------------------------------
(defun c:PP_FILE ( / path)
  (PP_init)
  (setq path (getfiled "Select pump piping data file" (getvar "TEMPPREFIX") "txt" 8))
  (if path (PP_DrawFromFile path) (princ "\nCancelled."))
  (princ))

(defun c:PP_CLEAR ( / ss i n)
  (PP_init)
  (setq n 0)
  (if (setq ss (PP_ssget-tagged))
    (progn (setq i 0)
      (repeat (sslength ss)
        (if (not (vl-catch-all-error-p
                   (vl-catch-all-apply 'vla-Delete (list (vlax-ename->vla-object (ssname ss i))))))
          (setq n (1+ n)))
        (setq i (1+ i)))))
  (if (> n 0)
    (progn (vla-Regen *PP_DOC* 1)
           (princ (strcat "\nRemoved " (itoa n) " objects drawn by PUMPPIPE.")))
    (princ "\nNothing to remove - PUMPPIPE has not drawn anything here yet."))
  (princ))

;;;------------------------------------------------------------------
;;; c:PUMPPIPE - start the bridge from inside AutoCAD (same as c:SUMP).
;;; Needs this folder on the AutoCAD support file search path so findfile
;;; can locate the bridge script. Otherwise double-click PumpPiping.bat.
;;;
;;; WScript.Shell.Run with integer 0 as the wait flag: :vlax-false still
;;; waited and froze AutoCAD in the SUMP project. Window style 7 = minimised,
;;; so closing that window is how the user stops the service.
;;;------------------------------------------------------------------
(defun PP_run (cmd style / sh)
  (setq sh (vl-catch-all-apply 'vlax-create-object (list "WScript.Shell")))
  (if (vl-catch-all-error-p sh)
    nil
    (progn
      (vl-catch-all-apply 'vlax-invoke (list sh 'Run cmd style 0))
      (vl-catch-all-apply 'vlax-release-object (list sh))
      T)))

(defun c:PUMPPIPE ( / ps1)
  (setq ps1 (findfile "Start-PumpBridge.ps1"))
  (if (null ps1)
    (progn
      (princ "\nPUMPPIPE: cannot find Start-PumpBridge.ps1.")
      (princ "\n          Add the CAD_ParametricPump folder under OPTIONS > Files > Support File Search Path,")
      (princ "\n          or double-click PumpPiping.bat in that folder."))
    (progn
      ;; -NoNewDwg: the user is already in a drawing, draw into that one
      (PP_run (strcat "powershell.exe -NoProfile -ExecutionPolicy Bypass -File "
                      (chr 34) ps1 (chr 34) " -Port " *PP_PORT* " -NoNewDwg") 7)
      (princ (strcat "\nPUMPPIPE " *PP_VER* " - the page opens in your browser in a moment."))))
  (princ))

(princ (strcat "\nPUMPPIPE.lsp " *PP_VER* " loaded.  Commands: PUMPPIPE / PP_FILE / PP_CLEAR"))
(princ)
