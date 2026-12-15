/*
 * Minimal one-way view binder used by the JANO interface. No dependencies.
 *
 * Template syntax, in plain HTML:
 *   {{path}}                       in text nodes
 *   data-bind-<attr>="a {{path}}"  sets <attr> from the template string (disabled, checked: "true" or "false")
 *   data-on-<event>="path"         calls the function at `path` with the event
 *   <j-if data-test="path">        shown only when the value is truthy
 *   <j-for data-list="path" data-as="item">  repeats its children per item
 *   <g data-for="path" data-as="item">       the same on any element; use it inside <svg> and <select>
 *
 * A view is an object with renderVals() returning the values the template
 * reads, and setState(patch) to change its state and redraw.
 */
(function (root) {
  'use strict';
  var HOLE = /\{\{\s*([\w.]+)\s*\}\}/g;

  function lookup(scope, path) {
    var parts = path.split('.'), value = scope;
    for (var i = 0; i < parts.length && value != null; i++) value = value[parts[i]];
    return value;
  }
  function fill(template, scope) {
    return template.replace(HOLE, function (_, path) {
      var value = lookup(scope, path);
      return value == null ? '' : value;
    });
  }

  // Returns the updaters for `node` and its subtree. `ctx.scope` always holds the latest values.
  function compile(node, ctx) {
    var updaters = [];
    if (node.nodeType === 3) {
      if (node.nodeValue.indexOf('{{') >= 0) {
        var text = node.nodeValue, lastText = null;
        updaters.push(function (scope) {
          var next = fill(text, scope);
          if (next !== lastText) { node.nodeValue = next; lastText = next; }
        });
      }
      return updaters;
    }
    if (node.nodeType !== 1 && node.nodeType !== 11) return updaters;

    var isFor = node.nodeType === 1 && node.tagName === 'J-FOR';
    var listPath = node.nodeType === 1 ? node.getAttribute(isFor ? 'data-list' : 'data-for') : null;
    if (listPath) {
      // Runs before the element's own bindings, so a <select> has its options when its value is set.
      var as = node.getAttribute('data-as');
      var template = document.createDocumentFragment(), items = [];
      while (node.firstChild) template.appendChild(node.firstChild);
      updaters.push(function (scope) {
        var list = lookup(scope, listPath) || [];
        while (items.length < list.length) {
          var clone = template.cloneNode(true), itemCtx = { scope: scope };
          var item = { ctx: itemCtx, nodes: Array.prototype.slice.call(clone.childNodes), updaters: compile(clone, itemCtx) };
          node.appendChild(clone);
          items.push(item);
        }
        while (items.length > list.length) {
          items.pop().nodes.forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); });
        }
        items.forEach(function (it, i) {
          var child = Object.create(scope);
          child[as] = list[i];
          it.ctx.scope = child;
          it.updaters.forEach(function (u) { u(child); });
        });
      });
      if (isFor) return updaters;
    }

    if (node.nodeType === 1) {
      if (node.tagName === 'J-IF') {
        var test = node.getAttribute('data-test');
        updaters.push(function (scope) { node.style.display = lookup(scope, test) ? 'contents' : 'none'; });
      }
      var attrs = Array.prototype.slice.call(node.attributes);
      // `value` goes last so that min, max and step are already in place for range inputs.
      attrs.sort(function (a, b) { return (a.name === 'data-bind-value') - (b.name === 'data-bind-value'); });
      attrs.forEach(function (attr) {
        if (attr.name.indexOf('data-bind-') === 0) {
          var name = attr.name.slice(10), tpl = attr.value, last = null;
          updaters.push(function (scope) {
            var next = fill(tpl, scope);
            if (next === last) return;
            last = next;
            if (name === 'value') node.value = next;
            else if (name === 'disabled' || name === 'checked') node[name] = next === 'true';
            else node.setAttribute(name, next);
          });
        } else if (attr.name.indexOf('data-on-') === 0) {
          var path = attr.value;
          node.addEventListener(attr.name.slice(8), function (event) {
            var handler = lookup(ctx.scope, path);
            if (typeof handler === 'function') handler(event);
          });
        }
      });
    }
    if (listPath) return updaters; // the children were taken as the template
    Array.prototype.slice.call(node.childNodes).forEach(function (child) {
      updaters.push.apply(updaters, compile(child, ctx));
    });
    return updaters;
  }

  function View() {}
  View.prototype.setState = function (patch) {
    this.state = Object.assign({}, this.state, patch);
    if (this._draw) this._draw();
  };

  function mount(element, view) {
    var ctx = { scope: {} }, updaters = compile(element, ctx);
    view._draw = function () {
      ctx.scope = view.renderVals();
      updaters.forEach(function (u) { u(ctx.scope); });
    };
    view._draw();
    element.removeAttribute('data-cloak');
    return view;
  }

  var api = { View: View, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.JanoView = api;
})(typeof window !== 'undefined' ? window : globalThis);
